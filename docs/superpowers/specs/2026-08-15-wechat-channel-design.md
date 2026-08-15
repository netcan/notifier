# 微信渠道接入设计

日期：2026-08-15
状态：已确认

## 概述

在现有飞书消息推送服务基础上接入微信私信推送渠道。复用腾讯 `@tencent-weixin/openclaw-weixin`（MIT）插件中的 iLink 协议实现（QR 扫码登录 + 消息发送），以 vendoring 方式集成，**不依赖 OpenClaw 运行时**。对外 API 保持现有 schema 不变，新增 `channel` 与 `to` 字段，默认广播到所有已配置渠道。

## 范围

- 微信渠道**纯出站**（只发送，不接收消息）
- 单微信账户，文本类消息（text / markdown / post / card 转文本；image 不支持）
- 微信仅私信，不支持群聊（上游插件能力元数据未声明群聊）
- 飞书渠道现状完全不变

## 背景调研：OpenClaw 微信插件剖析

`@tencent-weixin/openclaw-weixin@2.4.6`（MIT）依赖结构：

- 核心微信协议层（iLink API 调用 `api/api.js`、QR 登录 `auth/login-qr.js`、账户/令牌存储 `auth/accounts.js`、消息发送 `messaging/send.js`）**零 openclaw import**，纯 Node.js
- openclaw 耦合仅存在于插件契约层，出站链路只用到 2 个 SDK 工具：
  - `openclaw/plugin-sdk/account-id` → `normalizeAccountId`（账户 id 归一化）
  - `openclaw/plugin-sdk/infra-runtime` → `withFileLock`（文件锁）
- hooks（`outbound-hooks.js`）、pairing（`auth/pairing.js`）、版本检查（`compat.js`）均为入站/授权用途，出站不需要

## 架构

```
POST /api/v1/messages
  → zod 校验（现有 schema + channel/to）
  → 解析目标渠道（默认广播全部已配置渠道）
  → 每渠道 convert 原生 payload → 发送
  → 聚合结果，单渠道失败不阻塞其他渠道
```

```
┌────────────┐  POST /api/v1/messages  ┌────────────────────┐  webhook    ┌───────────┐
│  调用方     │ ──────────────────────▶ │  Express 服务        │ ──────────▶ │ 飞书机器人  │
└────────────┘                         │  zod 校验 → 渠道分发    │            └───────────┘
                                       │  ┌──────────────┐   │  iLink API  ┌───────────┐
                                       │  │ WechatClient │ ──┼───────────▶ │ 微信个人号  │
                                       │  └──────────────┘   │  (QR 登录)   └───────────┘
                                       └────────────────────┘
```

### 组件结构

```
src/
├── server.ts              # 入口：加载配置 → 构建渠道注册表 → 启动
├── app.ts                 # Express 装配 + 错误中间件（现状）
├── config.ts              # 环境变量解析（新增微信配置）
├── schemas.ts             # 新增 channel / to 字段
├── channels/
│   ├── types.ts           # Channel 接口、SendResult
│   └── registry.ts        # 按配置构建渠道列表、按 channel 字段解析
├── feishu/                # 现状不变
├── wechat/
│   ├── vendor/            # MIT vendored 腾讯代码（api/ auth/ messaging/ util/ storage/）
│   │   ├── api/api.js     # iLink HTTP 调用层（纯 Node，零改动）
│   │   ├── api/types.js
│   │   ├── auth/login-qr.js   # QR 登录流程
│   │   ├── auth/accounts.js   # 账户/令牌存储（shim normalizeAccountId）
│   │   ├── messaging/send.js  # 文本发送（零改动）
│   │   ├── messaging/markdown-filter.js
│   │   ├── util/{logger,random,redact}.js
│   │   └── storage/state-dir.js
│   ├── shims.ts           # normalizeAccountId / withFileLock 本地实现（~40 行）
│   ├── login.ts           # 登录管理：启动出码 + token 失效自动重登（互斥、超时）
│   ├── client.ts          # WechatClient：send(text)、health、token 状态、失效上报
│   └── convert.ts         # post/card → markdown → 纯文本
└── routes/messages.ts     # 改为多渠道分发
```

### vendoring 规则

- 只拷贝出站链路所需文件（见上），删除 hooks / pairing / compat / monitor / inbound
- 拷贝文件保持原样（含文件头 MIT 声明），仅改写 `openclaw/plugin-sdk/*` import 指向 `../shims.js`
- `src/wechat/vendor/` 顶部放 `README.md` 记录来源版本（当前 `2.4.6`）、拷贝日期、刷新流程：
  `npm pack @tencent-weixin/openclaw-weixin` → 解压 → 拷出站文件 → 改写 import → 跑测试
- 上游发版后人工刷新 vendor；刷新后必须全量跑测试

## API 契约

### POST /api/v1/messages — 发送消息

现有 schema（text / markdown / post / image / card）**不变**，新增可选字段：

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `channel` | `"all" \| "feishu" \| "wechat"` | `"all"` | 目标渠道；`all` = 广播到所有已配置渠道 |
| `to` | string | - | 微信接收者 wxid，`channel` 含 wechat 时必填 |

微信侧转换：

| 请求 type | 微信处理 |
|-----------|---------|
| `text` | 直接发送 |
| `markdown` | `StreamingMarkdownFilter` 转纯文本发送 |
| `post` | 转为 markdown 文本再转纯文本发送 |
| `card` | 同上 |
| `image` | 不支持，该渠道返回错误（见响应） |

### 响应

- 成功：`200 {"success":true,"results":{"feishu":"ok","wechat":"ok"}}`
- 校验失败：`400 {"error":"validation_error","detail":"<字段级错误>"}`（含 wechat 渠道缺 `to`）
- 任一渠道失败：`502 {"error":"<channel>_error","detail":"...","results":{"feishu":"ok","wechat":"failed:<原因>"}}`——成功渠道仍发送，失败信息标注渠道
- 网络错误/超时：`502`
- 未捕获异常：`500`

## 微信登录生命周期

登录由独立组件 `login.ts` 统一管理（含启动登录与运行中重登两个入口），全程异步、不阻塞其他渠道：

- **启动时**：无 token → 终端打印二维码（`qrcode-terminal`）等待扫码，登录成功后 token 落盘，服务继续启动；登录状态不阻塞服务启动，无 token 时微信渠道标记不可用，其他渠道正常服务
- **运行中 token 失效自动重登**：
  - 检测：`send` 返回 iLink 错误码 `ret === -14`（`STALE_TOKEN_ERRCODE`）判定 token 失效
  - 触发：后台自动打印新二维码等待扫码，超时（10 分钟）放弃并保持"未登录"状态，等待下次发送失败再次触发
  - 互斥：同一时间只允许一个登录流程（并发触发合并为一次）
  - 登录成功后新 token 落盘，微信渠道自动恢复
- **重登期间发送**：快速失败 `502 wechat_not_logged_in`，不排队
- **飞书通路完全独立**：微信登录/重登/失效均不影响飞书渠道任何行为

### 环境变量

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| `FEISHU_WEBHOOK_URL` | 否* | - | *至少配置一个渠道即可：只用微信时可不配 |
| `FEISHU_WEBHOOK_SECRET` | 否 | - | 现状 |
| `WECHAT_STATE_DIR` | 否 | `./data/wechat` | 令牌/账户数据目录 |
| `WECHAT_AUTO_LOGIN` | 否 | `true` | 启动时自动出码 |
| `PORT` | 否 | 3000 | 现状 |

## 错误处理

- zod 校验失败 → 400
- 微信渠道错误统一 `WechatError`（含 token 失效、iLink 返回错误、网络错误）→ 502 `wechat_error`
- 未登录/重登中发送 → 502 `wechat_not_logged_in`（快速失败，不排队）
- token 失效（`ret === -14`）→ 触发自动重登，不阻塞其他渠道
- 广播模式单渠道失败不阻塞其他渠道，响应聚合各渠道结果
- 兜底 500 中间件

## 日志

- 沿用 pino-http；微信发送失败记录 `{channel:"wechat", err}` 
- 不记录 `to` 之外的敏感内容；token 永不打日志（沿用上游 `redact.js`）

## 测试

- `convert.test.ts`：post / card → markdown → 纯文本转换；text / markdown 直通
- `client.test.ts`：mock `apiPostFetch`（vi.mock），覆盖发送成功、iLink 错误、token 失效
- `login.test.ts`：登录状态机——启动无 token 出码、登录成功落盘、超时放弃、运行中 token 失效自动重登（互斥合并、重登期间发送快速失败）
- `api.test.ts`：channel 路由、`to` 必填校验、广播部分失败聚合、仅微信配置时飞书渠道缺省、重登期间飞书不受影响
- 脚本：`npm test`、`npm run lint`、`npm run typecheck`

## 明确不做（YAGNI）

- 微信入站（接收/回复消息）
- 微信多账户
- 微信群聊
- 微信图片/文件/视频发送
- 消息持久化 / 重试队列
- 微信消息撤回
- API 鉴权
