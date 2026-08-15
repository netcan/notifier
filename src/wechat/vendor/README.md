# wechat vendor 目录

来自 `@tencent-weixin/openclaw-weixin@2.4.6`（MIT，Tencent），仅包含出站链路
（QR 登录 + 消息发送 + 账户/令牌存储），**不含** OpenClaw 插件契约层
（hooks / pairing 授权 / monitor / inbound / channel 注册）。

## 与上游的差异（唯一允许的改动）

| 文件 | 改动 |
|------|------|
| `auth/accounts.js` | `import { normalizeAccountId } from "openclaw/plugin-sdk/account-id"` → `"../shims.js"` |
| `auth/pairing.js` | `import { withFileLock } from "openclaw/plugin-sdk/infra-runtime"` → `"../shims.js"` |
| `util/logger.js` | `import { resolvePreferredOpenClawTmpDir } from "openclaw/plugin-sdk/infra-runtime"` → `"../shims.js"` |
| `storage/state-dir.js` | `resolveStateDir()` 改为读 `WECHAT_STATE_DIR` env，默认 `./data/wechat`；顺带删除了不再使用的 `os` import 与旧注释 |

`accounts.js` 中 `triggerWeixinChannelReload` 的动态 import 字符串保留原样（永不被调用）。

## 刷新流程

```bash
npm pack @tencent-weixin/openclaw-weixin@<new-version>
tar xzf tencent-weixin-openclaw-weixin-<new-version>.tgz
# 拷贝 Task 1 Step 2 列出的 10 个文件覆盖 vendor 目录
# 重做 Step 3 / Step 4 的 4 处改写
npm test   # 全量回归
```

注意：`api/api.js` 通过向上查找 `package.json` 读取 `ilink_appid` 与 `version`，
本项目根 `package.json` 已含 `"ilink_appid": "bot"`。
