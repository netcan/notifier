# 微信渠道接入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有飞书通知服务中接入微信私信推送渠道——vendoring 腾讯 `@tencent-weixin/openclaw-weixin`（MIT）的 iLink 出站代码，QR 扫码登录，token 失效自动重登，对外统一 HTTP 接口（新增 `channel`/`to` 字段，默认广播），全程不依赖 OpenClaw 运行时。

**Architecture:** 拷贝上游插件的出站链路源码（~12 个文件）到 `src/wechat/vendor/`，用本地 `shims.ts` 替换仅有的 2 个 `openclaw/plugin-sdk` import。新增 `channels/` 渠道抽象层（`Channel` 接口 + 注册表），路由按 `channel` 字段分发到各渠道，聚合结果。`WechatLoginManager` 统一管理启动出码与运行中 token 失效（`ret === -14`）自动重登，互斥 + 超时。

**Tech Stack:** Node.js 20+ / TypeScript (NodeNext ESM, allowJs) / Express 5 / zod / undici (MockAgent) / vitest / qrcode-terminal@0.12.0

**Spec:** `docs/superpowers/specs/2026-08-15-wechat-channel-design.md`

## Global Constraints

- TypeScript 严格模式（`strict: true`），ESM（NodeNext，相对导入带 `.js` 后缀），`tsconfig.json` 需加 `"allowJs": true`（vendored 代码是 .js）
- 依赖上限：仅新增 `qrcode-terminal@0.12.0`（上游 pinned 版本）；不安装 `openclaw` 任何包
- `package.json` 需增加顶层 `"ilink_appid": "bot"`——vendored `api/api.js` 通过向上查找 package.json 读取此字段作为 iLink 协议头
- vendored 代码保持上游原样，**只允许 4 处改动**：3 个 `openclaw/plugin-sdk/*` import 改为 `../shims.js`，`storage/state-dir.js` 的 `resolveStateDir` 改为读 `WECHAT_STATE_DIR` env（默认 `./data/wechat`）
- eslint 需忽略 `src/wechat/vendor/**`；`.gitignore` 需加 `data/`
- 涉及 vendored 模块（含 logger）的测试，必须在动态 `import()` 之前设置 `process.env.WECHAT_STATE_DIR`（logger 在模块加载时缓存日志目录）
- 微信 token/账户数据绝不进 git（`data/` 已忽略），token 不打日志（沿用 vendored `redact.js`）
- 每个 task 结束必须 commit
- 测试文件在 `tests/`，与现有项目一致

---

### Task 1: vendoring 上游源码 + 本地 shims + 工具链适配

**Files:**
- Modify: `package.json`（加 `ilink_appid` + `qrcode-terminal` 依赖）
- Modify: `tsconfig.json`（加 `allowJs`）
- Modify: `eslint.config.js`（忽略 vendor）
- Modify: `.gitignore`（加 `data/`）
- Create: `src/wechat/vendor/shims.ts`
- Create: `src/wechat/vendor/README.md`
- Create: 10 个 vendored 上游文件（见步骤）
- Test: `tests/vendor.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `src/wechat/vendor/shims.ts` 导出 `normalizeAccountId(raw: string): string`（`"a@im.bot"` → `"a-im.bot"`，对应上游注释的 filesystem-safe 归一化）、`resolvePreferredOpenClawTmpDir(): string`（`<WECHAT_STATE_DIR>/logs`）、`withFileLock<T>(filePath: string, opts: unknown, fn: () => Promise<T>): Promise<T>`（单进程下直接执行 fn）
  - vendored 模块可直接被 `import`：`auth/accounts.js`（`listIndexedWeixinAccountIds`/`loadWeixinAccount`/`saveWeixinAccount`/`registerWeixinAccountId`/`clearStaleAccountsForUserId`/`DEFAULT_BASE_URL`）、`auth/login-qr.js`（`startWeixinLoginWithQr`/`waitForWeixinLogin`/`displayQRCode`/`DEFAULT_ILINK_BOT_TYPE`）、`messaging/send.js`（`sendMessageWeixin`）、`messaging/markdown-filter.js`（`StreamingMarkdownFilter`）
- 说明：vendored `.js` 与 `shims.ts` 同目录（`src/wechat/vendor/`），import 重写后相对路径为 `../shims.js`

- [ ] **Step 1: 下载并解压上游包（临时目录，不进 repo）**

```bash
rm -rf /tmp/wechat-vendor && mkdir -p /tmp/wechat-vendor && cd /tmp/wechat-vendor
npm pack @tencent-weixin/openclaw-weixin@2.4.6 --silent
tar xzf tencent-weixin-openclaw-weixin-2.4.6.tgz
ls package/dist/src/
```

Expected: 输出 `api/ auth/ cdn/ config/ media/ messaging/ monitor/ storage/ util/` 等目录

- [ ] **Step 2: 拷贝出站链路文件到 vendor 目录**

```bash
cd /Volumes/Works/vibe-coding/notifier
mkdir -p src/wechat/vendor/{api,auth,messaging,storage,util}
cp /tmp/wechat-vendor/package/dist/src/api/api.js        src/wechat/vendor/api/
cp /tmp/wechat-vendor/package/dist/src/api/types.js      src/wechat/vendor/api/
cp /tmp/wechat-vendor/package/dist/src/auth/accounts.js  src/wechat/vendor/auth/
cp /tmp/wechat-vendor/package/dist/src/auth/login-qr.js  src/wechat/vendor/auth/
cp /tmp/wechat-vendor/package/dist/src/auth/pairing.js   src/wechat/vendor/auth/
cp /tmp/wechat-vendor/package/dist/src/messaging/send.js src/wechat/vendor/messaging/
cp /tmp/wechat-vendor/package/dist/src/messaging/markdown-filter.js src/wechat/vendor/messaging/
cp /tmp/wechat-vendor/package/dist/src/storage/state-dir.js src/wechat/vendor/storage/
cp /tmp/wechat-vendor/package/dist/src/util/logger.js    src/wechat/vendor/util/
cp /tmp/wechat-vendor/package/dist/src/util/random.js    src/wechat/vendor/util/
cp /tmp/wechat-vendor/package/dist/src/util/redact.js    src/wechat/vendor/util/
```

Expected: `find src/wechat/vendor -type f | sort` 列出 10 个文件

- [ ] **Step 3: 改写 3 处 `openclaw/plugin-sdk/*` import**

`src/wechat/vendor/auth/accounts.js` 第 3 行：

```js
// 改前
import { normalizeAccountId } from "openclaw/plugin-sdk/account-id";
// 改后
import { normalizeAccountId } from "../shims.js";
```

`src/wechat/vendor/auth/pairing.js` 第 3 行：

```js
// 改前
import { withFileLock } from "openclaw/plugin-sdk/infra-runtime";
// 改后
import { withFileLock } from "../shims.js";
```

`src/wechat/vendor/util/logger.js` 第 4 行：

```js
// 改前
import { resolvePreferredOpenClawTmpDir } from "openclaw/plugin-sdk/infra-runtime";
// 改后
import { resolvePreferredOpenClawTmpDir } from "../shims.js";
```

改完后运行 `grep -rn "openclaw" src/wechat/vendor/ --include="*.js"`，Expected: 无输出（`accounts.js` 里 `triggerWeixinChannelReload` 的字符串 `"openclaw/plugin-sdk/config-runtime"` 是动态 import 字符串且永不被我们调用，保留不动）

- [ ] **Step 4: 改写 `state-dir.js` 的 state dir seam**

`src/wechat/vendor/storage/state-dir.js`，将整个 `resolveStateDir` 函数体替换为：

```js
export function resolveStateDir() {
    return (process.env.WECHAT_STATE_DIR?.trim() ||
        path.join(process.cwd(), "data", "wechat"));
}
```

- [ ] **Step 5: 写 shims.ts**

`src/wechat/vendor/shims.ts`:

```ts
/**
 * 本地 shim，替换 vendored 上游代码对 openclaw/plugin-sdk 的 import。
 * 上游：@tencent-weixin/openclaw-weixin@2.4.6 (MIT)，见 ./README.md
 */
import fs from "node:fs";
import path from "node:path";

function wechatStateDir(): string {
  return process.env.WECHAT_STATE_DIR?.trim() || path.join(process.cwd(), "data", "wechat");
}

/**
 * 上游 openclaw/plugin-sdk 的 account-id 归一化：把原始 ilink_bot_id
 * （形如 "hex@im.bot"）转成文件系统安全 key（形如 "hex-im.bot"）。
 */
export function normalizeAccountId(raw: string): string {
  const id = raw.trim();
  if (!id) throw new Error("accountId is required");
  return id.replace(/@/g, "-");
}

/** 上游用 openclaw tmp dir 写日志；这里指向我们的 state dir/logs。 */
export function resolvePreferredOpenClawTmpDir(): string {
  return path.join(wechatStateDir(), "logs");
}

/**
 * 上游文件锁（proper-lockfile 语义）。单进程 notifier 无并发写者，
 * 直接执行即可；仍保留目录创建以保证路径可用。
 */
export async function withFileLock<T>(
  filePath: string,
  _opts: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  return fn();
}
```

- [ ] **Step 6: 写 vendor README**

`src/wechat/vendor/README.md`:

```markdown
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
| `storage/state-dir.js` | `resolveStateDir()` 改为读 `WECHAT_STATE_DIR` env，默认 `./data/wechat` |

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
```

- [ ] **Step 7: 修改 package.json**

在 `"type": "module"` 之后加一行顶层字段，并在 dependencies 加 qrcode-terminal：

```json
{
  "name": "notifier",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "ilink_appid": "bot",
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^5.1.0",
    "pino": "^9.5.0",
    "pino-http": "^10.3.0",
    "qrcode-terminal": "0.12.0",
    "undici": "^6.21.0",
    "zod": "^3.24.1"
  }
}
```

- [ ] **Step 8: 修改 tsconfig.json（加 allowJs）**

在 `"skipLibCheck": true` 后加 `"allowJs": true`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "allowJs": true,
    "forceConsistentCasingInFileNames": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src"]
}
```

- [ ] **Step 9: 修改 eslint 与 .gitignore**

`eslint.config.js`:

```js
import tseslint from "typescript-eslint";

export default tseslint.config({
  ignores: ["dist/", "src/wechat/vendor/**"],
}, ...tseslint.configs.recommended);
```

`.gitignore` 末尾加：

```
data/
```

- [ ] **Step 10: 安装依赖**

Run: `npm install`
Expected: `qrcode-terminal@0.12.0` 进入 package-lock.json，无报错

- [ ] **Step 11: 写 vendor 冒烟测试**

`tests/vendor.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-vendor-"));

let filter: typeof import("../src/wechat/vendor/messaging/markdown-filter.js");
let accounts: typeof import("../src/wechat/vendor/auth/accounts.js");
let shims: typeof import("../src/wechat/vendor/shims.js");
let send: typeof import("../src/wechat/vendor/messaging/send.js");

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  filter = await import("../src/wechat/vendor/messaging/markdown-filter.js");
  accounts = await import("../src/wechat/vendor/auth/accounts.js");
  shims = await import("../src/wechat/vendor/shims.js");
  send = await import("../src/wechat/vendor/messaging/send.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("vendored wechat modules", () => {
  it("exposes sendMessageWeixin", () => {
    expect(typeof send.sendMessageWeixin).toBe("function");
  });

  it("StreamingMarkdownFilter strips images and keeps bold", () => {
    const f = new filter.StreamingMarkdownFilter();
    expect(f.feed("**bold** ![alt](http://x/y.png)") + f.flush()).toBe("**bold** ");
  });

  it("loadWeixinAccount returns null for unknown account", () => {
    expect(accounts.loadWeixinAccount("nope")).toBeNull();
  });

  it("normalizeAccountId maps @ to -", () => {
    expect(shims.normalizeAccountId("abc@im.bot")).toBe("abc-im.bot");
  });

  it("withFileLock runs the function", async () => {
    await expect(shims.withFileLock("some/file.json", {}, async () => 42)).resolves.toBe(42);
  });

  it("state dir is controlled by WECHAT_STATE_DIR", () => {
    expect(accounts.listIndexedWeixinAccountIds()).toEqual([]);
  });
});
```

- [ ] **Step 12: 运行确认通过**

Run: `npx vitest run tests/vendor.test.ts`
Expected: 6 passed（若 import 报 `Cannot find module ... openclaw`，说明 Step 3 改写未生效）

- [ ] **Step 13: 全量验证 + Commit**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过（eslint 不扫 vendor 目录）

```bash
git add package.json package-lock.json tsconfig.json eslint.config.js .gitignore src/wechat/vendor tests/vendor.test.ts
git commit -m "feat: vendor tencent weixin outbound runtime with local shims"
```

---

### Task 2: 微信消息转换 `toWechatText`

**Files:**
- Create: `src/wechat/convert.ts`
- Test: `tests/wechat-convert.test.ts`

**Interfaces:**
- Consumes: `SendMessageBody`（`src/schemas.ts`）、`StreamingMarkdownFilter`（`src/wechat/vendor/messaging/markdown-filter.js`）
- Produces:
  - `export class WechatUnsupportedError extends Error` —— image 类型在微信渠道抛出
  - `export function toWechatText(body: SendMessageBody): string` —— text 直通；markdown 经 StreamingMarkdownFilter 转纯文本；post/card 先渲染成 markdown 再过 filter；image 抛 `WechatUnsupportedError`

- [ ] **Step 1: 写失败测试**

`tests/wechat-convert.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-convert-"));

let convert: typeof import("../src/wechat/convert.js");

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  convert = await import("../src/wechat/convert.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("toWechatText", () => {
  it("passes text through", () => {
    expect(convert.toWechatText({ type: "text", text: "hello" })).toBe("hello");
  });

  it("filters markdown to plain text", () => {
    expect(convert.toWechatText({ type: "markdown", markdown: "###### deep **保留** ![img](http://x/y.png)" })).toBe("deep **保留** ");
  });

  it("renders post as markdown then filters", () => {
    const content = {
      zh_cn: {
        title: "部署完成",
        content: [
          { tag: "text", text: "服务已重启" },
          { tag: "a", text: "查看日志", href: "https://logs.example.com" },
          { tag: "at", user_id: "ou_123" },
          { tag: "img", image_key: "img_v2_x" },
        ],
      },
    };
    expect(convert.toWechatText({ type: "post", content })).toBe(
      "# 部署完成\n服务已重启\n[查看日志](https://logs.example.com)\n@ou_123",
    );
  });

  it("renders card as markdown then filters", () => {
    const card = {
      header: { title: { tag: "plain_text", content: "构建失败" } },
      elements: [
        { tag: "div", text: { tag: "lark_md", content: "**编译错误**" } },
        { tag: "hr" },
        { tag: "note", elements: [{ tag: "plain_text", content: "详见日志" }] },
        { tag: "img", img_key: "img_v2_x" },
      ],
    };
    expect(convert.toWechatText({ type: "card", card })).toBe("# 构建失败\n**编译错误**\n---\n详见日志");
  });

  it("throws WechatUnsupportedError for image", () => {
    expect(() => convert.toWechatText({ type: "image", imageKey: "img_v2_x" })).toThrow(
      convert.WechatUnsupportedError,
    );
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/wechat-convert.test.ts`
Expected: FAIL，`Cannot find module '../src/wechat/convert.js'`

- [ ] **Step 3: 写实现**

`src/wechat/convert.ts`:

```ts
import type { SendMessageBody } from "../schemas.js";
import { StreamingMarkdownFilter } from "./vendor/messaging/markdown-filter.js";

export class WechatUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WechatUnsupportedError";
  }
}

function toPlainText(markdown: string): string {
  const filter = new StreamingMarkdownFilter();
  return filter.feed(markdown) + filter.flush();
}

interface PostItem {
  tag?: string;
  text?: string;
  href?: string;
  user_id?: string;
}

interface PostBlock {
  title?: string;
  content?: unknown[];
}

function postToMarkdown(content: Record<string, unknown>): string {
  const langKey =
    Object.keys(content).find((k) => typeof content[k] === "object" && content[k] !== null) ?? "";
  const block = content[langKey] as PostBlock | undefined;
  if (!block) return "";
  const lines: string[] = [];
  if (block.title) lines.push(`# ${block.title}`);
  for (const raw of block.content ?? []) {
    const item = raw as PostItem;
    if (item.tag === "text" && item.text) lines.push(item.text);
    else if (item.tag === "a" && item.text) lines.push(item.href ? `[${item.text}](${item.href})` : item.text);
    else if (item.tag === "at" && item.user_id) lines.push(`@${item.user_id}`);
  }
  return lines.join("\n");
}

function extractText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.filter((x) => typeof x === "string").join("");
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.content === "string") return obj.content;
  }
  return "";
}

interface CardElement {
  tag?: string;
  text?: unknown;
  content?: unknown;
  elements?: unknown[];
}

function cardToMarkdown(card: Record<string, unknown>): string {
  const lines: string[] = [];
  const header = card.header as { title?: { content?: unknown } } | undefined;
  const title = extractText(header?.title?.content);
  if (title) lines.push(`# ${title}`);
  const elements = Array.isArray(card.elements) ? (card.elements as CardElement[]) : [];
  for (const el of elements) {
    switch (el.tag) {
      case "div":
      case "markdown": {
        const text = extractText(el.text);
        if (text) lines.push(text);
        break;
      }
      case "hr":
        lines.push("---");
        break;
      case "note": {
        const parts = (el.elements ?? [])
          .map((n) => extractText((n as CardElement).content))
          .filter(Boolean);
        if (parts.length) lines.push(parts.join(" "));
        break;
      }
    }
  }
  return lines.join("\n");
}

export function toWechatText(body: SendMessageBody): string {
  switch (body.type) {
    case "text":
      return body.text;
    case "markdown":
      return toPlainText(body.markdown);
    case "post":
      return toPlainText(postToMarkdown(body.content));
    case "card":
      return toPlainText(cardToMarkdown(body.card));
    case "image":
      throw new WechatUnsupportedError("image messages are not supported on wechat channel");
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/wechat-convert.test.ts`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add src/wechat/convert.ts tests/wechat-convert.test.ts
git commit -m "feat: add wechat text conversion for post/card/markdown"
```

---

### Task 3: 微信发送客户端 `WechatClient`

**Files:**
- Create: `src/wechat/client.ts`
- Test: `tests/wechat-client.test.ts`

**Interfaces:**
- Consumes: `sendMessageWeixin`、`DEFAULT_BASE_URL`（`src/wechat/vendor/messaging/send.js`、`src/wechat/vendor/auth/accounts.js`）、`listIndexedWeixinAccountIds`、`loadWeixinAccount`（vendor accounts）
- Produces:
  - `export type WechatErrorKind = "not_logged_in" | "stale_token" | "send_failed"`
  - `export class WechatError extends Error`，构造 `(kind: WechatErrorKind, message: string)`，`name = "WechatError"`
  - `export class WechatClient`：`constructor(options: { timeoutMs?: number; onStaleToken: () => void })`；`hasToken(): boolean`（index 有账户且文件有 token）；`send(text: string, to: string): Promise<void>` —— 未登录抛 `WechatError("not_logged_in", ...)`；iLink 返回 `ret === -14` 时调用 `onStaleToken()` 并抛 `WechatError("stale_token", ...)`；其他错误抛 `WechatError("send_failed", ...)`
- 说明：stale token 判定 = vendored `api/api.js` `sendMessage` 抛错消息含 `ret=-14`（上游 `STALE_TOKEN_ERRCODE`，见 vendor `api/session-guard.js` 常量注释，该文件未 vendor，字符串判定即可）

- [ ] **Step 1: 写失败测试**

`tests/wechat-client.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-client-"));

let clientMod: typeof import("../src/wechat/client.js");

function seedAccount(id: string, token: string): void {
  const root = path.join(stateDir, "openclaw-weixin");
  fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
  fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify([id]));
  fs.writeFileSync(path.join(root, "accounts", `${id}.json`), JSON.stringify({ token, baseUrl: "https://ilinkai.weixin.qq.com" }));
}

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  clientMod = await import("../src/wechat/client.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("WechatClient", () => {
  let agent: MockAgent;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
  });

  afterEach(() => {
    agent.close();
  });

  it("reports no token when no account registered", () => {
    const client = new clientMod.WechatClient({ onStaleToken: () => {} });
    expect(client.hasToken()).toBe(false);
  });

  it("hasToken is true after seeding an account", () => {
    seedAccount("bot-1-im.bot", "tok123");
    const client = new clientMod.WechatClient({ onStaleToken: () => {} });
    expect(client.hasToken()).toBe(true);
  });

  it("throws not_logged_in when no account", async () => {
    const client = new clientMod.WechatClient({ onStaleToken: vi.fn() });
    await expect(client.send("hi", "wxid_1")).rejects.toMatchObject({
      name: "WechatError",
      kind: "not_logged_in",
    });
  });

  it("sends text and resolves on ret=0", async () => {
    seedAccount("bot-1-im.bot", "tok123");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    let captured: Record<string, unknown> = {};
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply((opts) => {
      captured = JSON.parse(opts.body as string) as Record<string, unknown>;
      return { statusCode: 200, data: '{"ret":0}' };
    });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi", "wxid_1")).resolves.toBeUndefined();
    expect(onStaleToken).not.toHaveBeenCalled();

    const msg = captured.msg as Record<string, unknown>;
    expect(msg.to_user_id).toBe("wxid_1");
    const items = msg.item_list as Array<Record<string, unknown>>;
    expect(items[0]?.text_item).toEqual({ text: "hi" });
  });

  it("triggers onStaleToken and throws stale_token on ret=-14", async () => {
    seedAccount("bot-1-im.bot", "tok123");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: -14, errmsg: "stale token" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi", "wxid_1")).rejects.toMatchObject({
      name: "WechatError",
      kind: "stale_token",
    });
    expect(onStaleToken).toHaveBeenCalledTimes(1);
  });

  it("throws send_failed on other iLink errors without stale trigger", async () => {
    seedAccount("bot-1-im.bot", "tok123");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: 9, errmsg: "rate limited" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi", "wxid_1")).rejects.toMatchObject({
      name: "WechatError",
      kind: "send_failed",
    });
    expect(onStaleToken).not.toHaveBeenCalled();
  });

  it("throws send_failed on network failure", async () => {
    seedAccount("bot-1-im.bot", "tok123");
    const client = new clientMod.WechatClient({ onStaleToken: vi.fn(), timeoutMs: 50 });
    await expect(client.send("hi", "wxid_1")).rejects.toMatchObject({ name: "WechatError", kind: "send_failed" });
  });
});
```

注意：`agent.disableNetConnect()` 拦截所有出网请求，最后一条网络失败用例用 `https://unreachable.invalid` 会先被 MockAgent 拦下抛错——仍得到 `send_failed`（classifyFetchError 归类为网络错误后抛出）。若该用例超时而非快速失败，可去掉 `agent.disableNetConnect()` 改用 `pool.intercept` 全拦截；以测试实际通过为准，断言不变。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/wechat-client.test.ts`
Expected: FAIL，`Cannot find module '../src/wechat/client.js'`

- [ ] **Step 3: 写实现**

`src/wechat/client.ts`:

```ts
import {
  DEFAULT_BASE_URL,
  listIndexedWeixinAccountIds,
  loadWeixinAccount,
} from "./vendor/auth/accounts.js";
import { sendMessageWeixin } from "./vendor/messaging/send.js";

export type WechatErrorKind = "not_logged_in" | "stale_token" | "send_failed";

export class WechatError extends Error {
  constructor(
    public readonly kind: WechatErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "WechatError";
  }
}

function isStaleTokenError(err: unknown): boolean {
  return err instanceof Error && /ret=-14/.test(err.message);
}

export interface WechatClientOptions {
  timeoutMs?: number;
  onStaleToken: () => void;
}

export class WechatClient {
  private readonly timeoutMs: number;
  private readonly onStaleToken: () => void;

  constructor(options: WechatClientOptions) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.onStaleToken = options.onStaleToken;
  }

  hasToken(): boolean {
    const ids = listIndexedWeixinAccountIds();
    return ids.some((id) => Boolean(loadWeixinAccount(id)?.token?.trim()));
  }

  async send(text: string, to: string): Promise<void> {
    const ids = listIndexedWeixinAccountIds();
    const id = ids[ids.length - 1];
    if (!id) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no account registered");
    }
    const account = loadWeixinAccount(id);
    if (!account?.token?.trim()) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no token for account");
    }
    try {
      await sendMessageWeixin({
        to,
        text,
        opts: {
          baseUrl: account.baseUrl?.trim() || DEFAULT_BASE_URL,
          token: account.token,
          timeoutMs: this.timeoutMs,
        },
      });
    } catch (err) {
      if (isStaleTokenError(err)) {
        this.onStaleToken();
        throw new WechatError("stale_token", `wechat_token_expired: ${(err as Error).message}`);
      }
      throw new WechatError("send_failed", err instanceof Error ? err.message : String(err));
    }
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/wechat-client.test.ts`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add src/wechat/client.ts tests/wechat-client.test.ts
git commit -m "feat: add wechat client with stale token detection"
```

---

### Task 4: 登录管理器 `WechatLoginManager`

**Files:**
- Create: `src/wechat/login.ts`
- Test: `tests/wechat-login.test.ts`

**Interfaces:**
- Consumes: `startWeixinLoginWithQr`、`waitForWeixinLogin`、`displayQRCode`、`DEFAULT_ILINK_BOT_TYPE`（vendor `auth/login-qr.js`）、`saveWeixinAccount`、`registerWeixinAccountId`、`clearStaleAccountsForUserId`（vendor `auth/accounts.js`）、`normalizeAccountId`（`src/wechat/vendor/shims.js`）
- Produces:
  - `export type LoginStatus = "idle" | "logging_in" | "logged_in" | "not_logged_in"`
  - `export class WechatLoginManager`：`constructor(options: { autoLogin: boolean; timeoutMs?: number; displayQr?: (url: string) => void | Promise<void> })`（timeoutMs 默认 600_000=10 分钟；displayQr 默认 vendor `displayQRCode`）
  - `getStatus(): LoginStatus`
  - `hasToken(): boolean`
  - `ensureLoggedIn(): Promise<boolean>` —— 有 token → `logged_in` 返回 true；无 token 且 autoLogin → 跑登录流程；否则 `not_logged_in` 返回 false
  - `triggerRelogin(): void` —— fire-and-forget 启动登录流程；若已有登录进行中则合并（互斥，不重复出码）
- 登录成功流程：`startWeixinLoginWithQr` → 无 qrcodeUrl 则失败 → `displayQr(url)` → `waitForWeixinLogin({sessionKey, timeoutMs, verbose:false, botType})` → connected 后 `normalizeAccountId(accountId)` → `saveWeixinAccount(id, {token, baseUrl, userId})` → `registerWeixinAccountId(id)` → userId 存在时 `clearStaleAccountsForUserId(id, userId, undefined)`

- [ ] **Step 1: 写失败测试**

`tests/wechat-login.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-login-"));

let loginMod: typeof import("../src/wechat/login.js");

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  loginMod = await import("../src/wechat/login.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("WechatLoginManager", () => {
  let agent: MockAgent;
  let qrFetchCount: number;

  function mockQrFlow(opts: { waitFirst?: boolean; confirmed?: boolean } = {}) {
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    qrFetchCount = 0;
    pool.intercept({
      path: "/ilink/bot/get_bot_qrcode",
      method: "POST",
    }).reply((_opts) => {
      qrFetchCount += 1;
      return {
        statusCode: 200,
        data: JSON.stringify({ qrcode: "q1", qrcode_img_content: "https://qr.example.com/x" }),
      };
    });
    if (opts.confirmed === false) {
      pool.intercept({
        path: /\/ilink\/bot\/get_qrcode_status/,
        method: "GET",
      }).reply(200, { status: "wait" });
    } else if (opts.waitFirst) {
      const replies = [{ status: "wait" }, { status: "confirmed", bot_token: "bt1", ilink_bot_id: "bot-1@im.bot", baseurl: "https://ilinkai.weixin.qq.com", ilink_user_id: "u1" }];
      let i = 0;
      pool.intercept({
        path: /\/ilink\/bot\/get_qrcode_status/,
        method: "GET",
      }).reply(() => {
        const r = replies[i] ?? replies[replies.length - 1]!;
        i += 1;
        return { statusCode: 200, data: JSON.stringify(r) };
      });
    } else {
      pool.intercept({
        path: /\/ilink\/bot\/get_qrcode_status/,
        method: "GET",
      }).reply(200, { status: "confirmed", bot_token: "bt1", ilink_bot_id: "bot-1@im.bot", baseurl: "https://ilinkai.weixin.qq.com", ilink_user_id: "u1" });
    }
  }

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.mkdirSync(stateDir, { recursive: true });
  });

  afterEach(() => {
    agent.close();
  });

  it("returns false when no token and autoLogin disabled", async () => {
    const manager = new loginMod.WechatLoginManager({ autoLogin: false });
    await expect(manager.ensureLoggedIn()).resolves.toBe(false);
    expect(manager.getStatus()).toBe("not_logged_in");
  });

  it("is logged in when token exists on disk", async () => {
    const root = path.join(stateDir, "openclaw-weixin");
    fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
    fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify(["bot-1-im.bot"]));
    fs.writeFileSync(path.join(root, "accounts", "bot-1-im.bot.json"), JSON.stringify({ token: "tok123" }));

    const manager = new loginMod.WechatLoginManager({ autoLogin: true });
    await expect(manager.ensureLoggedIn()).resolves.toBe(true);
    expect(manager.getStatus()).toBe("logged_in");
  });

  it("logs in via QR and persists account", async () => {
    mockQrFlow({});
    const displayQr = vi.fn();
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 60_000, displayQr });

    await expect(manager.ensureLoggedIn()).resolves.toBe(true);
    expect(displayQr).toHaveBeenCalledWith("https://qr.example.com/x");
    expect(manager.getStatus()).toBe("logged_in");

    const accountPath = path.join(stateDir, "openclaw-weixin", "accounts", "bot-1-im.bot.json");
    expect(fs.existsSync(accountPath)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(accountPath, "utf-8")) as { token?: string };
    expect(saved.token).toBe("bt1");
  });

  it("waits for scan before confirming", async () => {
    mockQrFlow({ waitFirst: true });
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 60_000 });
    await expect(manager.ensureLoggedIn()).resolves.toBe(true);
  });

  it("times out while waiting for scan", async () => {
    mockQrFlow({ confirmed: false });
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 1200 });
    await expect(manager.ensureLoggedIn()).resolves.toBe(false);
    expect(manager.getStatus()).toBe("not_logged_in");
  });

  it("coalesces concurrent relogin triggers", async () => {
    mockQrFlow({});
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 60_000 });
    manager.triggerRelogin();
    manager.triggerRelogin();
    manager.triggerRelogin();
    await vi.waitFor(() => {
      expect(manager.getStatus()).toBe("logged_in");
    });
    expect(qrFetchCount).toBe(1);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/wechat-login.test.ts`
Expected: FAIL，`Cannot find module '../src/wechat/login.js'`

- [ ] **Step 3: 写实现**

`src/wechat/login.ts`:

```ts
import {
  clearStaleAccountsForUserId,
  listIndexedWeixinAccountIds,
  loadWeixinAccount,
  registerWeixinAccountId,
  saveWeixinAccount,
} from "./vendor/auth/accounts.js";
import {
  DEFAULT_ILINK_BOT_TYPE,
  displayQRCode,
  startWeixinLoginWithQr,
  waitForWeixinLogin,
} from "./vendor/auth/login-qr.js";
import { normalizeAccountId } from "./vendor/shims.js";

export type LoginStatus = "idle" | "logging_in" | "logged_in" | "not_logged_in";

export interface WechatLoginManagerOptions {
  autoLogin: boolean;
  timeoutMs?: number;
  displayQr?: (url: string) => void | Promise<void>;
}

export class WechatLoginManager {
  private readonly autoLogin: boolean;
  private readonly timeoutMs: number;
  private readonly displayQr: (url: string) => void | Promise<void>;
  private status: LoginStatus = "idle";
  private loginInProgress = false;

  constructor(options: WechatLoginManagerOptions) {
    this.autoLogin = options.autoLogin;
    this.timeoutMs = options.timeoutMs ?? 600_000;
    this.displayQr = options.displayQr ?? displayQRCode;
  }

  getStatus(): LoginStatus {
    return this.status;
  }

  hasToken(): boolean {
    const ids = listIndexedWeixinAccountIds();
    return ids.some((id) => Boolean(loadWeixinAccount(id)?.token?.trim()));
  }

  async ensureLoggedIn(): Promise<boolean> {
    if (this.hasToken()) {
      this.status = "logged_in";
      return true;
    }
    this.status = "not_logged_in";
    if (!this.autoLogin) return false;
    return this.runLogin();
  }

  triggerRelogin(): void {
    void this.runLogin();
  }

  private async runLogin(): Promise<boolean> {
    if (this.loginInProgress) return false;
    this.loginInProgress = true;
    this.status = "logging_in";
    try {
      const start = await startWeixinLoginWithQr({ botType: DEFAULT_ILINK_BOT_TYPE });
      if (!start.qrcodeUrl) {
        this.status = "not_logged_in";
        return false;
      }
      await this.displayQr(start.qrcodeUrl);
      const wait = await waitForWeixinLogin({
        sessionKey: start.sessionKey,
        timeoutMs: this.timeoutMs,
        verbose: false,
        botType: DEFAULT_ILINK_BOT_TYPE,
      });
      if (wait.connected && wait.botToken && wait.accountId) {
        const id = normalizeAccountId(wait.accountId);
        saveWeixinAccount(id, {
          token: wait.botToken,
          baseUrl: wait.baseUrl,
          userId: wait.userId,
        });
        registerWeixinAccountId(id);
        if (wait.userId) {
          clearStaleAccountsForUserId(id, wait.userId, undefined);
        }
        this.status = "logged_in";
        return true;
      }
      this.status = "not_logged_in";
      return false;
    } finally {
      this.loginInProgress = false;
    }
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/wechat-login.test.ts`
Expected: 6 passed（timeout 用例约 2 秒，waitFirst 用例约 1 秒）

- [ ] **Step 5: Commit**

```bash
git add src/wechat/login.ts tests/wechat-login.test.ts
git commit -m "feat: add wechat login manager with auto relogin"
```

---

### Task 5: 渠道抽象层 + 配置扩展

**Files:**
- Create: `src/channels/types.ts`
- Create: `src/channels/registry.ts`
- Modify: `src/config.ts`
- Modify: `.env.example`
- Test: `tests/config.test.ts`
- Test: `tests/registry.test.ts`

**Interfaces:**
- Consumes: `Config`（`src/config.ts`）、`FeishuClient`、`FeishuError`、`toFeishuPayload`、`WechatClient`、`WechatLoginManager`、`WechatError`、`toWechatText`、`SendMessageBody`
- Produces:
  - `src/channels/types.ts`：
    - `export interface SendOptions { to?: string }`
    - `export interface Channel { readonly id: "feishu" | "wechat"; send(body: SendMessageBody, opts: SendOptions): Promise<void>; isAvailable(): boolean }`
    - `export interface Channels { feishu?: Channel; wechat?: Channel }`
  - `src/channels/registry.ts`：
    - `export interface BuiltChannels { channels: Channels; wechatLogin?: WechatLoginManager }`
    - `export function buildChannels(config: Config): BuiltChannels` —— feishu 配置存在则建 feishu 渠道（webhook 调用 + `toFeishuPayload` 转换）；wechat 配置存在则建 wechat 渠道（`client.hasToken()` 检查 + `toWechatText` + `client.send`）+ `WechatLoginManager`，`WechatClient.onStaleToken` 触发 `login.triggerRelogin()`，渠道 `isAvailable` = `login.getStatus() === "logged_in"`
  - `src/config.ts` 新 `Config`：`{ feishu?: { webhookUrl: string; secret?: string }; wechat?: { autoLogin: boolean }; port: number }`；`loadConfig(env)` 要求至少配置一个渠道，`FEISHU_WEBHOOK_URL` 改为可选

- [ ] **Step 1: 写失败测试**

`tests/config.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("accepts feishu-only config", () => {
    const cfg = loadConfig({ FEISHU_WEBHOOK_URL: "https://open.feishu.cn/hook/x" });
    expect(cfg.feishu?.webhookUrl).toBe("https://open.feishu.cn/hook/x");
    expect(cfg.wechat).toBeUndefined();
    expect(cfg.port).toBe(3000);
  });

  it("accepts wechat-only config", () => {
    const cfg = loadConfig({ WECHAT_STATE_DIR: "/tmp/wx" });
    expect(cfg.feishu).toBeUndefined();
    expect(cfg.wechat?.autoLogin).toBe(true);
  });

  it("honours WECHAT_AUTO_LOGIN=false", () => {
    const cfg = loadConfig({ WECHAT_AUTO_LOGIN: "false" });
    expect(cfg.wechat?.autoLogin).toBe(false);
  });

  it("rejects config with no channel", () => {
    expect(() => loadConfig({})).toThrow(/at least one channel/i);
  });
});
```

`tests/registry.test.ts`:

```ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import type { Config } from "../src/config.js";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-registry-"));

let registry: typeof import("../src/channels/registry.js");

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  registry = await import("../src/channels/registry.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

function makeConfig(partial: Partial<Config>): Config {
  return { feishu: { webhookUrl: "https://open.feishu.cn/hook/x" }, port: 3000, ...partial };
}

describe("buildChannels", () => {
  it("builds feishu channel only when wechat absent", () => {
    const { channels, wechatLogin } = registry.buildChannels(makeConfig({}));
    expect(channels.feishu?.id).toBe("feishu");
    expect(channels.wechat).toBeUndefined();
    expect(wechatLogin).toBeUndefined();
  });

  it("builds wechat channel when wechat configured", () => {
    const { channels, wechatLogin } = registry.buildChannels(makeConfig({ wechat: { autoLogin: true } }));
    expect(channels.wechat?.id).toBe("wechat");
    expect(wechatLogin).toBeDefined();
  });

  it("feishu channel is always available", () => {
    const { channels } = registry.buildChannels(makeConfig({}));
    expect(channels.feishu?.isAvailable()).toBe(true);
  });

  it("wechat channel sends text through the real client", async () => {
    const root = path.join(stateDir, "openclaw-weixin");
    fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
    fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify(["bot-1-im.bot"]));
    fs.writeFileSync(
      path.join(root, "accounts", "bot-1-im.bot.json"),
      JSON.stringify({ token: "tok123", baseUrl: "https://ilinkai.weixin.qq.com" }),
    );

    const agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    let captured: Record<string, unknown> = {};
    agent.get("https://ilinkai.weixin.qq.com").intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply((opts) => {
      captured = JSON.parse(opts.body as string) as Record<string, unknown>;
      return { statusCode: 200, data: '{"ret":0}' };
    });

    const { channels } = registry.buildChannels(makeConfig({ wechat: { autoLogin: true } }));
    await channels.wechat!.send({ type: "text", text: "hello" }, { to: "wxid_1" });

    const msg = captured.msg as Record<string, unknown>;
    expect(msg.to_user_id).toBe("wxid_1");
    const items = msg.item_list as Array<Record<string, unknown>>;
    expect(items[0]?.text_item).toEqual({ text: "hello" });
    agent.close();
  });
});
```

注意：`registry` 及其依赖（vendored 模块 + logger）在模块加载时读取 `WECHAT_STATE_DIR`，因此必须在动态 `import()` 之前设置 env（模式同 Task 3/4）。

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/config.test.ts tests/registry.test.ts`
Expected: FAIL，`Cannot find module '../src/config.js'` 或 `'../src/channels/registry.js'`

- [ ] **Step 3: 写实现**

`src/config.ts`（整体替换）：

```ts
import { z } from "zod";

const envSchema = z.object({
  FEISHU_WEBHOOK_URL: z.string().url().optional(),
  FEISHU_WEBHOOK_SECRET: z.string().optional(),
  WECHAT_STATE_DIR: z.string().optional(),
  WECHAT_AUTO_LOGIN: z.coerce.boolean().default(true),
  PORT: z.coerce.number().int().positive().default(3000),
});

export interface Config {
  feishu?: { webhookUrl: string; secret?: string };
  wechat?: { autoLogin: boolean };
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `invalid environment: ${parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")}`,
    );
  }
  const feishu = parsed.data.FEISHU_WEBHOOK_URL
    ? { webhookUrl: parsed.data.FEISHU_WEBHOOK_URL, secret: parsed.data.FEISHU_WEBHOOK_SECRET || undefined }
    : undefined;
  const wechat = parsed.data.WECHAT_STATE_DIR !== undefined
    ? { autoLogin: parsed.data.WECHAT_AUTO_LOGIN }
    : undefined;
  if (!feishu && !wechat) {
    throw new Error(
      "invalid environment: at least one channel is required (FEISHU_WEBHOOK_URL or WECHAT_STATE_DIR)",
    );
  }
  return { feishu, wechat, port: parsed.data.PORT };
}
```

`src/channels/types.ts`:

```ts
import type { SendMessageBody } from "../schemas.js";

export interface SendOptions {
  to?: string;
}

export interface Channel {
  readonly id: "feishu" | "wechat";
  send(body: SendMessageBody, opts: SendOptions): Promise<void>;
  isAvailable(): boolean;
}

export interface Channels {
  feishu?: Channel;
  wechat?: Channel;
}
```

`src/channels/registry.ts`:

```ts
import type { Config } from "../config.js";
import { FeishuClient } from "../feishu/client.js";
import { toFeishuPayload } from "../feishu/convert.js";
import { WechatClient, WechatError } from "../wechat/client.js";
import { toWechatText } from "../wechat/convert.js";
import { WechatLoginManager } from "../wechat/login.js";
import type { Channel, Channels } from "./types.js";

export interface BuiltChannels {
  channels: Channels;
  wechatLogin?: WechatLoginManager;
}

export function buildChannels(config: Config): BuiltChannels {
  const channels: Channels = {};
  let wechatLogin: WechatLoginManager | undefined;

  if (config.feishu) {
    const client = new FeishuClient({
      webhookUrl: config.feishu.webhookUrl,
      secret: config.feishu.secret,
    });
    channels.feishu = {
      id: "feishu",
      send: (body) => client.send(toFeishuPayload(body)),
      isAvailable: () => true,
    };
  }

  if (config.wechat) {
    const login = new WechatLoginManager({ autoLogin: config.wechat.autoLogin });
    const client = new WechatClient({
      onStaleToken: () => {
        login.triggerRelogin();
      },
    });
    const wechatChannel: Channel = {
      id: "wechat",
      send: async (body, opts) => {
        if (!client.hasToken()) {
          throw new WechatError("not_logged_in", "wechat_not_logged_in");
        }
        await client.send(toWechatText(body), opts.to ?? "");
      },
      isAvailable: () => login.getStatus() === "logged_in",
    };
    channels.wechat = wechatChannel;
    wechatLogin = login;
  }

  return { channels, wechatLogin };
}
```

`.env.example` 更新为：

```
FEISHU_WEBHOOK_URL=https://open.feishu.cn/open-apis/bot/v2/hook/your-token
FEISHU_WEBHOOK_SECRET=
WECHAT_STATE_DIR=./data/wechat
WECHAT_AUTO_LOGIN=true
PORT=3000
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/config.test.ts tests/registry.test.ts`
Expected: 全部通过

- [ ] **Step 5: 全量回归 + Commit**

Run: `npm run typecheck && npm test`
Expected: 通过（现有 tests/api.test.ts 尚未改造，仍走旧 `createApp(client)` 签名，本 task 不动它）

```bash
git add src/config.ts src/channels .env.example tests/config.test.ts tests/registry.test.ts
git commit -m "feat: add channel abstraction and registry, extend config"
```

---

### Task 6: schema 扩展 + 路由多渠道分发 + app 装配改造

**Files:**
- Modify: `src/schemas.ts`（加 `channel`/`to`）
- Modify: `src/routes/messages.ts`（多渠道分发 + 聚合结果）
- Modify: `src/app.ts`（`createApp(channels: Channels)`）
- Modify: `tests/schemas.test.ts`（新增用例）
- Modify: `tests/api.test.ts`（适配新签名 + 新增分发用例）

**Interfaces:**
- Consumes: `Channels`、`Channel`（`src/channels/types.ts`）、`formatZodError`
- Produces:
  - `sendMessageSchema` 新增字段：`channel: z.enum(["all","feishu","wechat"]).default("all")`、`to: z.string().min(1).optional()`（用 `.and()` 组合到现有 discriminatedUnion 外，保持 `type` 判别不变）
  - `export function createMessagesRouter(channels: Channels): Router`
  - `export function createApp(channels: Channels): express.Express`

路由逻辑（`POST /api/v1/messages`）：
1. `sendMessageSchema.safeParse` 失败 → 400 `validation_error`
2. 解析目标渠道：`channel=all` → 全部已配置渠道；否则 `channels[channel]`；目标为空 → 400 `channel not configured: <channel>`
3. 目标含 wechat 且无 `to` → 400 `validation_error`，detail `to: required when channel includes wechat`
4. 逐个渠道发送：先 `isAvailable()` 检查（否则抛 `WechatError("not_logged_in", "wechat_not_logged_in")`），再 `send(body, {to})`；成功记 `"ok"`，失败记 `"failed: <message>"` 并记录首个错误
5. 全部成功 → `200 {success:true, results}`；有失败 → `502 {success:false, error:"<channelId>_error", detail:<首个失败消息>, results}`
6. 任一渠道抛错不阻塞其他渠道

- [ ] **Step 1: 改 schema 并写失败测试**

`src/schemas.ts`（在 `sendMessageSchema` 定义处替换）：

```ts
export const sendMessageSchema = z
  .object({
    channel: z.enum(["all", "feishu", "wechat"]).default("all"),
    to: z.string().min(1).optional(),
  })
  .and(
    z.discriminatedUnion("type", [
      textSchema,
      markdownSchema,
      postSchema,
      imageSchema,
      cardSchema,
    ]),
  );

export type SendMessageBody = z.infer<typeof sendMessageSchema>;
```

`tests/schemas.test.ts` 末尾追加：

```ts
describe("channel and to fields", () => {
  it("defaults channel to all", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.channel).toBe("all");
  });

  it("accepts explicit channel and to", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "wechat", to: "wxid_1" });
    expect(parsed.success).toBe(true);
  });

  it("rejects invalid channel", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "telegram" });
    expect(parsed.success).toBe(false);
  });

  it("rejects empty to", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello", to: "" });
    expect(parsed.success).toBe(false);
  });
});
```

Run: `npx vitest run tests/schemas.test.ts`
Expected: 原有用例通过，新用例 FAIL（`Cannot read properties of undefined` / channel 不存在）

- [ ] **Step 2: 写失败的路由测试**

`tests/api.test.ts` 整体替换为：

```ts
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { createApp } from "../src/app.js";
import { FeishuClient } from "../src/feishu/client.js";
import type { Channel, Channels } from "../src/channels/types.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

function feishuChannels(): Channels {
  return { feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true } };
}

function bothChannels(): Channels {
  return {
    feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
    wechat: { id: "wechat", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
  };
}

describe("POST /api/v1/messages — single feishu (backward compat)", () => {
  let agent: MockAgent;
  let client: FeishuClient;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    app = createApp({ feishu: { id: "feishu", send: (b) => client.send(b), isAvailable: () => true } });
  });

  afterEach(() => {
    agent.close();
  });

  it("sends text and returns 200 with results", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, results: { feishu: "ok" } });
  });

  it("returns 400 with field error for invalid body", async () => {
    const res = await request(app).post("/api/v1/messages").send({ type: "text" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation_error");
    expect(res.body.detail).toContain("text");
  });

  it("returns 400 for malformed json", async () => {
    const res = await request(app)
      .post("/api/v1/messages")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_json");
  });

  it("returns 502 with feishu detail on feishu failure", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 19001, StatusMessage: "key not exist" });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("feishu_error");
    expect(res.body.results).toEqual({ feishu: "failed: 19001: key not exist" });
  });
});

describe("POST /api/v1/messages — channel routing", () => {
  it("channel=all sends to every configured channel", async () => {
    const channels = bothChannels();
    const app = createApp(channels);
    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hi", to: "wxid_1" });
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).toHaveBeenCalledTimes(1);
    expect(channels.wechat!.send).toHaveBeenCalledTimes(1);
    expect(res.body.results).toEqual({ feishu: "ok", wechat: "ok" });
  });

  it("channel=wechat sends only to wechat", async () => {
    const channels = bothChannels();
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "wechat", to: "wxid_1" });
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).not.toHaveBeenCalled();
    expect(channels.wechat!.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "text" }),
      { to: "wxid_1" },
    );
  });

  it("channel=wechat without to returns 400", async () => {
    const channels = bothChannels();
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "wechat" });
    expect(res.status).toBe(400);
    expect(res.body.detail).toContain("to");
  });

  it("channel=wechat when not configured returns 400", async () => {
    const app = createApp(feishuChannels());
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "wechat" });
    expect(res.status).toBe(400);
    expect(res.body.detail).toContain("not configured");
  });

  it("partial failure aggregates results and returns 502", async () => {
    const channels = bothChannels();
    (channels.wechat!.send as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("wechat_not_logged_in"),
    );
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", to: "wxid_1" });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("wechat_error");
    expect(res.body.results).toEqual({ feishu: "ok", wechat: "failed: wechat_not_logged_in" });
    expect(channels.feishu!.send).toHaveBeenCalledTimes(1);
  });

  it("unavailable wechat channel fails fast without calling send", async () => {
    const channels: Channels = {
      feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
      wechat: { id: "wechat", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => false },
    };
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", to: "wxid_1" });
    expect(res.status).toBe(502);
    expect(res.body.results.wechat).toBe("failed: wechat_not_logged_in");
    expect(channels.wechat!.send).not.toHaveBeenCalled();
  });
});
```

Run: `npx vitest run tests/api.test.ts`
Expected: FAIL（`createApp` 签名不匹配 / 缺少 channel 字段）

- [ ] **Step 3: 写实现**

`src/routes/messages.ts`（整体替换）：

```ts
import { Router } from "express";
import type { Channel, Channels } from "../channels/types.js";
import { formatZodError, sendMessageSchema } from "../schemas.js";

function resolveTargets(channels: Channels, channel: "all" | "feishu" | "wechat"): Channel[] {
  if (channel === "all") return Object.values(channels);
  const target = channels[channel];
  return target ? [target] : [];
}

export function createMessagesRouter(channels: Channels): Router {
  const router = Router();

  router.post("/api/v1/messages", async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "validation_error", detail: formatZodError(parsed.error) });
      return;
    }
    const body = parsed.data;
    const targets = resolveTargets(channels, body.channel);
    if (targets.length === 0) {
      res.status(400).json({ error: "validation_error", detail: `channel not configured: ${body.channel}` });
      return;
    }
    if (targets.some((c) => c.id === "wechat") && !body.to) {
      res.status(400).json({ error: "validation_error", detail: "to: required when channel includes wechat" });
      return;
    }

    const results: Record<string, string> = {};
    let firstError: { id: string; message: string } | undefined;

    for (const target of targets) {
      try {
        if (!target.isAvailable()) {
          throw new Error("wechat_not_logged_in");
        }
        await target.send(body, { to: body.to });
        results[target.id] = "ok";
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        results[target.id] = `failed: ${message}`;
        firstError ??= { id: target.id, message };
      }
    }

    if (firstError) {
      res.status(502).json({
        success: false,
        error: `${firstError.id}_error`,
        detail: firstError.message,
        results,
      });
      return;
    }
    res.json({ success: true, results });
  });

  return router;
}
```

`src/app.ts`（仅签名与装配改）：

```ts
import express from "express";
import { pinoHttp } from "pino-http";
import type { Channels } from "./channels/types.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(channels: Channels): express.Express {
  const app = express();
  app.use(pinoHttp({ autoLogging: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(channels));

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const logger = req.log ?? console;
    logger.error(err);
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid_json", detail: "malformed JSON body" });
      return;
    }
    if (err instanceof Error && "type" in err && err.type === "entity.too.large") {
      res.status(413).json({ error: "payload_too_large", detail: "request body too large" });
      return;
    }
    res.status(500).json({ error: "internal_error", detail: "unexpected error" });
  });

  return app;
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/schemas.test.ts tests/api.test.ts`
Expected: 全部通过

- [ ] **Step 5: 全量回归 + Commit**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过

```bash
git add src/schemas.ts src/routes/messages.ts src/app.ts tests/schemas.test.ts tests/api.test.ts
git commit -m "feat: route messages to multiple channels with aggregated results"
```

---

### Task 7: server 装配 + README + 最终验证

**Files:**
- Modify: `src/server.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `loadConfig`、`buildChannels`、`createApp`
- Produces: 完整可运行服务——启动时若有 wechat 配置且 autoLogin 则后台 `ensureLoggedIn()`（不阻塞 listen），微信 token 失效时经 `WechatClient.onStaleToken → login.triggerRelogin()` 自动重登

- [ ] **Step 1: 修改 server.ts**

`src/server.ts`（整体替换）：

```ts
import "dotenv/config";
import { createApp } from "./app.js";
import { buildChannels } from "./channels/registry.js";
import { loadConfig } from "./config.js";

const config = loadConfig(process.env);

const { channels, wechatLogin } = buildChannels(config);

if (wechatLogin && config.wechat?.autoLogin) {
  void wechatLogin.ensureLoggedIn();
}

const app = createApp(channels);

app.listen(config.port, () => {
  console.log(`notifier listening on :${config.port}`);
});
```

- [ ] **Step 2: 更新 README**

`README.md` 整体替换：

```markdown
# notifier

统一消息推送服务。通过飞书自定义机器人 webhook 与微信私信（iLink 协议，QR 扫码登录）发送消息，对外提供统一的 HTTP 接口，默认广播到所有已配置渠道。

## 快速开始

```bash
cp .env.example .env
npm install
npm run dev
```

微信渠道首次启动会在终端打印二维码，用手机微信扫码即完成登录（token 保存在 `WECHAT_STATE_DIR`，不进入 git）。token 失效后服务会自动重新出码，不影响飞书渠道。

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| FEISHU_WEBHOOK_URL | 否* | - | 飞书自定义机器人 webhook 地址 |
| FEISHU_WEBHOOK_SECRET | 否 | - | 加签密钥，配置后自动签名 |
| WECHAT_STATE_DIR | 否* | ./data/wechat | 微信令牌/账户数据目录（配置即启用微信渠道） |
| WECHAT_AUTO_LOGIN | 否 | true | 启动时若未登录自动打印二维码 |
| PORT | 否 | 3000 | 监听端口 |

\* 至少配置一个渠道。

## API

### POST /api/v1/messages — 发送消息

```bash
curl -X POST http://localhost:3000/api/v1/messages \
  -H 'Content-Type: application/json' \
  -d '{"type":"text","text":"hello"}'
```

请求体可选字段：

| 字段 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `channel` | `"all" \| "feishu" \| "wechat"` | `"all"` | 目标渠道，默认广播 |
| `to` | string | - | 微信接收者 wxid，目标含 wechat 时必填 |

支持类型：text、markdown、post、image、card。微信渠道内 post/card 自动转为文本，image 不支持（返回渠道错误）；飞书行为不变。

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
```

- [ ] **Step 3: 全量验证**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过，无告警

- [ ] **Step 4: 手工冒烟（可选，有真实微信时）**

Run: `WECHAT_STATE_DIR=./data/wechat npm run dev`
Expected: 终端打印二维码；扫码后显示登录成功；然后：

```bash
curl -X POST http://localhost:3000/api/v1/messages -H 'Content-Type: application/json' \
  -d '{"type":"text","text":"hello from notifier","channel":"wechat","to":"<你的wxid>"}'
```

Expected: `{"success":true,"results":{"wechat":"ok"}}`，微信收到消息

- [ ] **Step 5: 收尾 Commit**

Run: `git status` 确认工作区干净，`git log --oneline` 应有 7 个本计划的提交

```bash
git add src/server.ts README.md
git commit -m "feat: wire wechat login into server entrypoint and document"
```

---

## 自审记录

- Spec 覆盖：vendoring（Task 1）、转换 post/card→markdown（Task 2）、发送/错误/失效检测（Task 3）、启动出码 + 运行中自动重登 + 互斥 + 超时 + 飞书独立（Task 4/7）、渠道抽象与配置（Task 5）、channel/to 字段与广播聚合（Task 6）、README（Task 7）
- 类型一致性：`Channel.send(body, opts: SendOptions)`、`Channels`、`WechatError.kind`、`WechatLoginManager` 各方法在 Task 3/4/5/6 间一致
- 已知取舍：stale token 通过错误消息 `ret=-14` 字符串判定（上游常量 -14）；`triggerWeixinChannelReload` 动态 import 保留但永不被调用
