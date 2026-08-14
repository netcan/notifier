# notifier

飞书消息推送服务。通过飞书自定义机器人 webhook 发送消息，对外提供统一的 HTTP 接口。

## 快速开始

```bash
cp .env.example .env   # 填入 FEISHU_WEBHOOK_URL
npm install
npm run dev
```

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| FEISHU_WEBHOOK_URL | 是 | - | 飞书自定义机器人 webhook 地址 |
| FEISHU_WEBHOOK_SECRET | 否 | - | 加签密钥，配置后自动签名 |
| PORT | 否 | 3000 | 监听端口 |

## API

### POST /api/v1/messages — 发送消息

```bash
curl -X POST http://localhost:3000/api/v1/messages \
  -H 'Content-Type: application/json' \
  -d '{"type":"text","text":"hello"}'
```

支持类型：text、markdown、post、image、card（详见 `docs/superpowers/specs/2026-08-14-notifier-design.md`）。

## 开发

```bash
npm run dev        # tsx watch
npm test           # vitest
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm run build && npm start  # 生产运行
```
