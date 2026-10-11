# 飞书消息推送服务设计

日期：2026-08-14
状态：已确认

2026-10-11 新增“IPv6 回环与 Windows 常驻部署”修订，状态为待审核；该修订尚未实施。

## 概述

一个本地运行的 HTTP 消息推送服务，对接单个飞书自定义机器人 webhook，对外提供统一的发送消息接口。调用方无需了解飞书 webhook 原始格式，通过服务自定义的友好格式即可向飞书群推送消息。

## 范围

- 本期只做**发送消息**，不支持修改/撤回消息（飞书自定义机器人 webhook 无此能力）
- 对接**单机器人**（单个 webhook URL）
- 支持消息类型：text、markdown、post、image、card

## 架构

```
┌────────────┐   POST /api/v1/messages   ┌──────────────────┐   飞书 webhook    ┌─────────────┐
│  调用方     │ ───────────────────────▶ │  Express 服务     │ ───────────────▶ │ 飞书机器人    │
│ (其他服务)  │                          │  zod 校验 → 格式转换 │    (签名可选)    │  (群)       │
└────────────┘                          └──────────────────┘                   └─────────────┘
```

### 技术栈

- Node.js + TypeScript
- Express 5（路由）
- zod（请求体校验）
- undici（HTTP 客户端，调飞书 webhook）
- pino + pino-http（日志）
- vitest（测试）
- nock（测试中 mock 飞书 webhook）
- eslint（lint）
- dotenv（读取 .env）

### 配置（环境变量）

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| `FEISHU_WEBHOOK_URL` | 是 | - | 飞书自定义机器人 webhook 地址 |
| `FEISHU_WEBHOOK_SECRET` | 否 | - | 加签密钥，配置后自动计算 timestamp+sign 签名 |
| `PORT` | 否 | 3000 | HTTP 监听端口 |

无鉴权：仅监听内网端口，调用方直连。

## API 契约

### POST /api/v1/messages — 发送消息

请求体以 `type` 为判别字段：

| type | 请求体示例 | 转换后飞书格式 |
|------|-----------|----------------|
| `text` | `{"type":"text","text":"hello"}` | `{msg_type:"text", content:{text:"hello"}}` |
| `markdown` | `{"type":"markdown","markdown":"**hi**"}` | 转为 `interactive` 卡片（`div` 元素 + `lark_md`），因为 webhook 无原生 markdown 类型 |
| `post` | `{"type":"post","title":"标题","content":{...}}` | `{msg_type:"post", content:{post:content}}`，content 透传飞书富文本结构 |
| `image` | `{"type":"image","imageKey":"img_v2_..."}` | `{msg_type:"image", content:{image_key:"..."}}` |
| `card` | `{"type":"card","card":{...}}` | `{msg_type:"interactive", card:{...}}`，卡片 JSON 透传 |

### 响应

- 成功：`200 {"success":true}`
- 请求体校验失败：`400 {"error":"validation_error","detail":"<字段级错误>"}`
- 飞书返回失败：`502 {"error":"feishu_error","detail":"<飞书错误码和消息>"}`
- 网络错误/超时（10s）：`502 {"error":"feishu_error","detail":"<网络失败原因>"}`
- 未捕获异常：`500`

## 组件结构

```
notifier/
├── src/
│   ├── server.ts        # 入口，读配置启动
│   ├── app.ts           # Express 装配 + 错误中间件
│   ├── config.ts        # 环境变量解析与校验
│   ├── schemas.ts       # zod schema
│   ├── feishu/
│   │   ├── client.ts    # webhook 调用、签名
│   │   └── convert.ts   # 友好格式 → 飞书格式
│   └── routes/messages.ts
├── tests/
├── .env.example
├── package.json
├── tsconfig.json
└── .eslintrc 等
```

## 错误处理

- zod 校验失败 → 400，返回字段级错误
- 飞书 webhook 返回 `StatusCode !== 0` → 502，携带飞书原始错误
- 网络错误/超时 → 502
- 兜底 500 中间件

## 日志

- pino-http 请求级日志：方法、路径、状态码、耗时
- 不记录请求体内容（可能含敏感信息）

## 测试

- 单元测试（vitest）：
  - `convert.ts` 5 种类型的格式转换
  - `client.ts` 签名计算
- 集成测试（nock mock 飞书 webhook）：
  - 发送成功（每种类型）
  - 校验失败 400
  - 飞书失败 502
- 脚本：`npm test`、`npm run lint`、`npm run typecheck`

## 明确不做（YAGNI）

- 修改/撤回消息接口
- 多机器人配置
- API 鉴权
- 图片上传（`imageKey` 由调用方自行获取）
- 消息持久化 / 重试队列

## 2026-10-11 修订：IPv6 回环与 Windows 常驻部署（待审核）

### 目标与现状

以 `ddd7c0c` 为实现基准。服务已支持飞书、微信、企业微信机器人和邮件；本修订只调整
监听与运行管理，不改变发送 API、渠道选择、内容转换或响应语义。

当前入口只配置 `PORT`，由 Node 默认选择监听地址，不能保证只接受 IPv6 本机访问。
目标部署在 Windows 用户目录 `%USERPROFILE%\notifier`，从 NAS 复制该项目的 `.env`；
本次已核实配置只有飞书与邮件，无需迁移扫码登录状态。NAS 服务继续按原配置运行。

### 监听与就绪

- 新增可选 `HOST`。显式值必须是合法、非空的 IPv4/IPv6 字面地址，不接受主机名、方括号、
  内嵌端口、作用域标记或 IPv4 映射 IPv6 地址。省略时保持现有 Node 监听默认行为。
- `PORT` 继续默认 3000，范围明确为 `1..65535`。Windows 部署设置 `HOST=::1`、`PORT=3001`。
- 显式 IPv6 地址启用 `ipv6Only`；绑定失败直接报错并非零退出，不改地址、不回退 IPv4 或全接口。
  日志记录实际绑定的地址、端口及启动结果，不打印环境配置或凭据。
- 增加只读 `GET /healthz`，返回 `200 {"status":"ok"}`，只证明 HTTP 服务就绪；不尝试发送、
  查询外部渠道或宣称消息已送达。不新增鉴权或通知状态存储。

### Windows 常驻方式

- 用 Windows 计划任务 `Notifier-Service` 管理，采用当前用户登录触发，与该虚拟机现有自动登录
  和常驻任务方式一致；首次安装完成后立即启动。无需另装服务包装器或保存 Windows 登录密码。
- 工作目录固定为项目根目录，运行已构建的 `node dist/server.js`，不使用开发 watch 模式。
  任务忽略重复启动、不设运行时长上限；异常退出后每分钟尝试重启，最多 5 次。
- 提供可重复执行的安装/更新入口和启动脚本。更新前确认目标任务身份并正常停止，确认进程与端口
  已退出后再启动；不得杀掉其他 Node 进程。脚本传播 Node 退出码，启动失败不能显示为成功。
- stdout/stderr 写入 ignored `outputs/service_logs/`，按本次启动时间命名；启动时清理超过 30 天的
  历史日志，保留当前日志。`.env` 保持 ignored，复制时不输出内容，不放入命令行参数或部署日志。
- 网络边界由配置保证：本实例只监听 `::1:3001`，不新增 IPv4 监听或端口转发。

### 验证与部署

1. 先以失败测试覆盖 HOST/PORT 校验、IPv6-only 绑定、错误地址不回退及健康接口无发送副作用；
   使用 fake 渠道、临时目录和随机端口，不加载真实 `.env`，不连接实际消息渠道。
2. 执行现有测试、typecheck、lint、build；验证合法的既有配置和消息 API 保持一致。
3. Windows 验证常驻任务启动、停止后端口释放、重复启动不增加进程，以及故障重启参数。
   正式服务仅用 IPv6 GET 健康检查验收，不自行发送测试消息。
4. 当前已授权的准备工作为 clone、复制 `.env` 和构建现有版本；上述代码与常驻入口在本版审核
   通过后实施。保留 NAS 原服务；正式任务启用前完成构建及隔离验证。
