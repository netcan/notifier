# 飞书消息推送服务设计

日期：2026-08-14
状态：已确认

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
