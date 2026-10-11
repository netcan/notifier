# notifier

统一消息推送服务。通过飞书自定义机器人 webhook、微信私信（iLink 协议）、企业微信智能机器人长连接和 SMTP 邮件发送消息，对外提供统一的 HTTP 接口，默认广播到所有已配置渠道。

## 快速开始

```bash
cp .env.example .env
npm install
npm run dev
```

微信渠道首次启动会在终端打印二维码，用手机微信扫码即完成登录（token 保存在 `WECHAT_STATE_DIR`，不进入 git）。当发送接口返回 `ret=-14` 表示登录凭证失效时，服务会自动重新登录；重登二维码请求不会携带旧 token。`ret=-2 / prepare failed`（含空错误信息）表示主动推送所需的会话上下文过期，并非掉线，因此不会触发二维码；若配置了飞书，服务会使用带彩色标题、分区正文和操作按钮的结构化卡片提示重新登录或在 ClawBot 中发送任意一条消息，同一轮故障只提醒一次，微信成功发送后自动解除提醒状态。飞书发送失败不会改变微信渠道的原始错误。

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| FEISHU_WEBHOOK_URL | 否* | - | 飞书自定义机器人 webhook 地址 |
| FEISHU_WEBHOOK_SECRET | 否 | - | 加签密钥，配置后自动签名 |
| WECHAT_STATE_DIR | 否* | ./data/wechat | 微信令牌/账户数据目录（配置即启用微信渠道） |
| WECHAT_AUTO_LOGIN | 否 | true | 启动时若未登录自动出码；配置飞书时会同步发送登录链接 |
| WECOM_AIBOT_BOT_ID | 否** | - | 企业微信智能机器人 API 模式的 Bot ID |
| WECOM_AIBOT_SECRET | 否** | - | 企业微信智能机器人 API 模式 Secret |
| WECOM_AIBOT_CHAT_ID | 否 | - | 发送目标：单聊填成员 `userid`，内部群填 `chatid`；未填时连接后会在日志打印候选值 |
| EMAIL_SMTP_HOST | 否*** | - | SMTP 主机；163 邮箱填 `smtp.163.com` |
| EMAIL_SMTP_PORT | 否 | 465 | SMTP 端口 |
| EMAIL_SMTP_SECURE | 否 | true | 使用 TLS 直连；163 的 465 端口填 `true` |
| EMAIL_SMTP_USER | 否*** | - | SMTP 用户名，163 填完整邮箱地址 |
| EMAIL_SMTP_PASSWORD | 否*** | - | SMTP 客户端授权码，不是邮箱登录密码 |
| EMAIL_FROM | 否 | EMAIL_SMTP_USER | 发件人地址 |
| EMAIL_TO | 否*** | - | 收件人地址；可用逗号分隔多个地址 |
| PORT | 否 | 3000 | 监听端口 |
| HOST | 否 | Node 默认监听 | IPv4/IPv6 字面地址；`::1` 仅允许本机 IPv6；不接受主机名、方括号、作用域或 IPv4 映射地址 |

\* 至少配置一个渠道。

\*\* 企业微信智能机器人需同时配置 Bot ID 与 Secret。服务会向企业微信建立 WSS 长连接并自动重连，无需备案域名、可信 IP 或回调 URL；同一个 Bot ID 只能由一个服务持有长连接。首次有人打开机器人或发送消息后，服务会打印 `WECOM_AIBOT_CHAT_ID` 的候选值，确认接收对象后再写入该项并重启服务。

\*\*\* 邮件通路需同时配置 `EMAIL_SMTP_HOST`、`EMAIL_SMTP_USER`、`EMAIL_SMTP_PASSWORD` 和 `EMAIL_TO`。Markdown 邮件会渲染为富文本 HTML，并保留纯文本回退；post/card 自动转为文本，image 不支持。

## API

### GET /healthz — HTTP 就绪

返回 `200 {"status":"ok"}`。此接口不调用任何消息渠道，也不证明渠道凭据有效或消息可送达。

### POST /api/v1/messages — 发送消息

```bash
curl -X POST http://localhost:3000/api/v1/messages \
  -H 'Content-Type: application/json' \
  -d '{"type":"text","text":"hello"}'
```

请求体可选字段：

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `channel` | `"all" \| "feishu" \| "wechat" \| "wecom-aibot" \| "email"` | `"all"` | 目标渠道，默认广播 |

微信渠道消息固定发给扫码登录者本人（token 登录时绑定的 `ilink_user_id`）；企业微信智能机器人渠道固定发给 `WECOM_AIBOT_CHAT_ID`。

支持类型：text、markdown、post、image、card。邮件渠道会把 Markdown 渲染为富文本 HTML，并同时保留纯文本正文；微信和邮件渠道内 post/card 自动转为文本；智能机器人渠道使用 Markdown 发送 text/markdown/post/card；邮件和智能机器人渠道的 image 当前不支持，因此会返回渠道错误；飞书行为不变。

响应示例（广播成功）：

```json
{ "success": true, "results": { "feishu": "ok", "wechat": "ok" } }
```

任一渠道失败时返回 502，`results` 标注各渠道结果，成功渠道仍已发送。

微信实现基于腾讯 `@tencent-weixin/openclaw-weixin`（MIT）出站代码 vendoring，不依赖 OpenClaw，见 `src/wechat/vendor/README.md`。

## 开发

```bash
npm run dev        # tsx watch
npm test           # vitest
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm run build && npm start  # 生产运行
```

## Windows 常驻部署与更新

在用户目录克隆仓库，在 ignored `.env` 中配置消息渠道。仅供本机 IPv6 使用时设置：

```dotenv
HOST=::1
PORT=3001
```

安装 Node.js 后，在仓库根目录执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/install-service.ps1
```

脚本安装锁定依赖、构建生产代码，注册并立即启动 `Notifier-Service`。任务在当前用户登录时
自动运行，因此无人值守启动依赖该机器已有的自动登录设置；异常退出每分钟重启一次，最多 5 次。
重复启动不会多开实例。就绪检查直连 IPv6，不经过系统代理，也不发送测试消息。

后续更新复用同一入口，`.env` 不随 Git 更新覆盖：

```powershell
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'pull failed' }
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/install-service.ps1
```

部署会停止本项目原任务和 Node 进程，重新安装、构建并检查新实例。构建失败保持停止并返回非零状态；
端口被其他进程占用时拒绝启动，不关闭其他进程。启动和渠道日志保存在 ignored
`outputs/service_logs/`，每次启动清理超过 30 天的日志。停止服务：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/install-service.ps1 -Action Stop
```

Windows 生命周期隔离验证使用临时目录、独立任务和 fake 渠道配置：
`powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/windows-service.test.ps1`。
