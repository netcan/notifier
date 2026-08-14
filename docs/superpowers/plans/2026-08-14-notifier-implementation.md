# 飞书消息推送服务 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个本地运行的 HTTP 服务，通过飞书自定义机器人 webhook 发送消息，调用方使用友好格式请求体。

**Architecture:** Express 5 暴露 `POST /api/v1/messages`，zod 校验请求体，`convert.ts` 将友好格式转换为飞书 webhook 格式，`feishu/client.ts` 用 undici fetch 调用 webhook（可选加签），pino 记录日志。

**Tech Stack:** Node.js 20+ / TypeScript (NodeNext ESM) / Express 5 / zod / undici / pino / pino-http / vitest / supertest / dotenv

**Spec:** `docs/superpowers/specs/2026-08-14-notifier-design.md`

## Global Constraints

- TypeScript 严格模式（`strict: true`），ESM（`"type": "module"`，模块解析 NodeNext，相对导入必须带 `.js` 后缀）
- 所有测试用 vitest；测试文件放 `tests/`，不在 `src/` 内
- 集成测试用 undici `MockAgent` mock 飞书（nock 无法拦截 undici，此为 spec 中 nock 的替代，角色相同）
- 飞书请求体中禁用 TS `Record<string, unknown>` 非空断言以外的类型体操；zod schema 是唯一校验来源
- 不记录请求体内容到日志
- 每次 task 结束必须 commit（git repo 已初始化）
- 版本基线：express@^5、zod@^3、undici@^6、vitest@^2、typescript@^5

---

### Task 1: 项目脚手架

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `eslint.config.js`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `src/server.ts`（临时 stub，Task 5 完善）
- Create: `tests/smoke.test.ts`

**Interfaces:**
- Consumes: 无
- Produces: 可运行的 `npm run typecheck` / `npm test` / `npm run lint`；后续 task 的目录与工具链

- [ ] **Step 1: 写 package.json**

```json
{
  "name": "notifier",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "lint": "eslint src tests"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^5.1.0",
    "pino": "^9.5.0",
    "pino-http": "^10.3.0",
    "undici": "^6.21.0",
    "zod": "^3.24.1"
  },
  "devDependencies": {
    "@eslint/js": "^9.17.0",
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.0",
    "@types/supertest": "^6.0.2",
    "eslint": "^9.17.0",
    "supertest": "^7.0.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "typescript-eslint": "^8.18.0",
    "vitest": "^2.1.8"
  }
}
```

- [ ] **Step 2: 写 tsconfig.json**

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
    "forceConsistentCasingInFileNames": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: 写 vitest.config.ts**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
  },
});
```

- [ ] **Step 4: 写 eslint.config.js**

```js
import tseslint from "typescript-eslint";

export default tseslint.config({
  ignores: ["dist/"],
}, ...tseslint.configs.recommended);
```

- [ ] **Step 5: 写 .gitignore**

```
node_modules/
dist/
.env
```

- [ ] **Step 6: 写 .env.example**

```
FEISHU_WEBHOOK_URL=https://open.feishu.cn/open-apis/bot/v2/hook/your-token
FEISHU_WEBHOOK_SECRET=
PORT=3000
```

- [ ] **Step 7: 写临时 stub**

`src/server.ts`:

```ts
console.log("stub");
```

`tests/smoke.test.ts`:

```ts
import { describe, expect, it } from "vitest";

describe("smoke", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 8: 安装依赖**

Run: `npm install`
Expected: 安装成功，`node_modules/` 出现，package-lock.json 生成

- [ ] **Step 9: 验证工具链**

Run: `npm run typecheck && npm test && npm run lint`
Expected: typecheck 无错误输出；vitest 1 passed；eslint 无告警（`console.log` 在 stub 中应无 no-console 规则，typescript-eslint recommended 默认不开启 no-console）

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: scaffold typescript project"
```

---

### Task 2: 请求体 zod schema

**Files:**
- Create: `src/schemas.ts`
- Test: `tests/schemas.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export const sendMessageSchema: z.ZodDiscriminatedUnion<...>` —— `type` 判别联合
  - `export type SendMessageBody = z.infer<typeof sendMessageSchema>`
  - `export function formatZodError(error: z.ZodError): string` —— 返回 `"字段: 原因; 字段: 原因"` 人类可读字符串

- [ ] **Step 1: 写失败测试**

`tests/schemas.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatZodError, sendMessageSchema } from "../src/schemas.js";

describe("sendMessageSchema", () => {
  it("accepts text", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "hello" }).success).toBe(true);
  });

  it("accepts markdown", () => {
    expect(sendMessageSchema.safeParse({ type: "markdown", markdown: "**hi**" }).success).toBe(true);
  });

  it("accepts post", () => {
    expect(sendMessageSchema.safeParse({ type: "post", content: { zh_cn: { title: "t", content: [] } } }).success).toBe(true);
  });

  it("accepts image", () => {
    expect(sendMessageSchema.safeParse({ type: "image", imageKey: "img_v2_x" }).success).toBe(true);
  });

  it("accepts card", () => {
    expect(sendMessageSchema.safeParse({ type: "card", card: { config: {} } }).success).toBe(true);
  });

  it("rejects unknown type", () => {
    expect(sendMessageSchema.safeParse({ type: "video", text: "x" }).success).toBe(false);
  });

  it("rejects missing field for type", () => {
    expect(sendMessageSchema.safeParse({ type: "text" }).success).toBe(false);
  });

  it("rejects empty text", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "" }).success).toBe(false);
  });
});

describe("formatZodError", () => {
  it("formats field errors", () => {
    const result = sendMessageSchema.safeParse({ type: "text" });
    if (result.success) throw new Error("expected failure");
    expect(formatZodError(result.error)).toContain("text");
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/schemas.test.ts`
Expected: FAIL，`Cannot find module '../src/schemas.js'`

- [ ] **Step 3: 写实现**

`src/schemas.ts`:

```ts
import { z } from "zod";

const textSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1),
});

const markdownSchema = z.object({
  type: z.literal("markdown"),
  markdown: z.string().min(1),
});

const postSchema = z.object({
  type: z.literal("post"),
  content: z.record(z.unknown()),
});

const imageSchema = z.object({
  type: z.literal("image"),
  imageKey: z.string().min(1),
});

const cardSchema = z.object({
  type: z.literal("card"),
  card: z.record(z.unknown()),
});

export const sendMessageSchema = z.discriminatedUnion("type", [
  textSchema,
  markdownSchema,
  postSchema,
  imageSchema,
  cardSchema,
]);

export type SendMessageBody = z.infer<typeof sendMessageSchema>;

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/schemas.test.ts`
Expected: 8 passed

- [ ] **Step 5: Commit**

```bash
git add src/schemas.ts tests/schemas.test.ts
git commit -m "feat: add send message zod schema"
```

---

### Task 3: 友好格式 → 飞书格式转换

**Files:**
- Create: `src/feishu/convert.ts`
- Test: `tests/convert.test.ts`

**Interfaces:**
- Consumes: `SendMessageBody`（来自 `src/schemas.ts`）
- Produces: `export function toFeishuPayload(body: SendMessageBody): Record<string, unknown>` —— 返回飞书 webhook 请求体（markdown 转为 interactive 卡片）

- [ ] **Step 1: 写失败测试**

`tests/convert.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { toFeishuPayload } from "../src/feishu/convert.js";

describe("toFeishuPayload", () => {
  it("converts text", () => {
    expect(toFeishuPayload({ type: "text", text: "hello" })).toEqual({
      msg_type: "text",
      content: { text: "hello" },
    });
  });

  it("converts markdown to interactive card", () => {
    expect(toFeishuPayload({ type: "markdown", markdown: "**hi**" })).toEqual({
      msg_type: "interactive",
      card: {
        config: { wide_screen_mode: true },
        elements: [{ tag: "div", text: { tag: "lark_md", content: "**hi**" } }],
      },
    });
  });

  it("converts post", () => {
    const content = { zh_cn: { title: "t", content: [] } };
    expect(toFeishuPayload({ type: "post", content })).toEqual({
      msg_type: "post",
      content: { post: content },
    });
  });

  it("converts image", () => {
    expect(toFeishuPayload({ type: "image", imageKey: "img_v2_x" })).toEqual({
      msg_type: "image",
      content: { image_key: "img_v2_x" },
    });
  });

  it("converts card", () => {
    const card = { config: { wide_screen_mode: true }, elements: [] };
    expect(toFeishuPayload({ type: "card", card })).toEqual({
      msg_type: "interactive",
      card,
    });
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/convert.test.ts`
Expected: FAIL，`Cannot find module '../src/feishu/convert.js'`

- [ ] **Step 3: 写实现**

`src/feishu/convert.ts`:

```ts
import type { SendMessageBody } from "../schemas.js";

export function toFeishuPayload(body: SendMessageBody): Record<string, unknown> {
  switch (body.type) {
    case "text":
      return { msg_type: "text", content: { text: body.text } };
    case "markdown":
      return {
        msg_type: "interactive",
        card: {
          config: { wide_screen_mode: true },
          elements: [{ tag: "div", text: { tag: "lark_md", content: body.markdown } }],
        },
      };
    case "post":
      return { msg_type: "post", content: { post: body.content } };
    case "image":
      return { msg_type: "image", content: { image_key: body.imageKey } };
    case "card":
      return { msg_type: "interactive", card: body.card };
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/convert.test.ts`
Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add src/feishu/convert.ts tests/convert.test.ts
git commit -m "feat: convert friendly format to feishu payload"
```

---

### Task 4: 飞书 webhook 客户端（签名 + 调用）

**Files:**
- Create: `src/feishu/client.ts`
- Test: `tests/client.test.ts`

**Interfaces:**
- Consumes: 无（自身独立）
- Produces:
  - `export class FeishuError extends Error`，构造参数 `(statusCode: number, statusMessage: string)`
  - `export function sign(timestamp: number, secret: string): string`
  - `export class FeishuClient`：`constructor(options: { webhookUrl: string; secret?: string; timeoutMs?: number })`；`send(payload: Record<string, unknown>): Promise<void>` —— 成功 resolve；飞书返回非 0 StatusCode 时 reject `FeishuError`；网络错误/超时 reject 原生 Error（带 cause）

- [ ] **Step 1: 写失败测试**

`tests/client.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { FeishuClient, FeishuError, sign } from "../src/feishu/client.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

describe("sign", () => {
  it("matches feishu spec", () => {
    expect(sign(1710000000, "test-secret")).toBe("uwGIsK7rKyRLgQ8KG3x2l2ScpJoWV11zCbp39UuciqA=");
  });
});

describe("FeishuClient", () => {
  let agent: MockAgent;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
  });

  afterEach(() => {
    agent.close();
  });

  it("sends payload and resolves on success", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    await expect(client.send({ msg_type: "text", content: { text: "hi" } })).resolves.toBeUndefined();
  });

  it("attaches timestamp and sign when secret configured", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL, secret: "test-secret" });
    await client.send({ msg_type: "text", content: { text: "hi" } });

    const requestBody = JSON.parse(pool.interceptors[0].calls[0].body as string);
    expect(typeof requestBody.timestamp).toBe("number");
    expect(requestBody.sign).toBe(sign(requestBody.timestamp, "test-secret"));
    expect(requestBody.msg_type).toBe("text");
  });

  it("rejects with FeishuError when feishu returns non-zero code", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 19001, StatusMessage: "key not exist" });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    await expect(client.send({})).rejects.toMatchObject({
      name: "FeishuError",
      statusCode: 19001,
      statusMessage: "key not exist",
    });
  });

  it("rejects with Error on network failure", async () => {
    const client = new FeishuClient({ webhookUrl: "https://unreachable.invalid/hook/x", timeoutMs: 100 });
    await expect(client.send({})).rejects.toThrow();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/client.test.ts`
Expected: FAIL，`Cannot find module '../src/feishu/client.js'`

- [ ] **Step 3: 写实现**

`src/feishu/client.ts`:

```ts
import { createHmac } from "node:crypto";
import { fetch } from "undici";

export class FeishuError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly statusMessage: string,
  ) {
    super(`feishu error ${statusCode}: ${statusMessage}`);
    this.name = "FeishuError";
  }
}

export function sign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  return createHmac("sha256", stringToSign).update("").digest("base64");
}

export interface FeishuClientOptions {
  webhookUrl: string;
  secret?: string;
  timeoutMs?: number;
}

interface FeishuResponse {
  StatusCode?: number;
  StatusMessage?: string;
}

export class FeishuClient {
  private readonly webhookUrl: string;
  private readonly secret?: string;
  private readonly timeoutMs: number;

  constructor(options: FeishuClientOptions) {
    this.webhookUrl = options.webhookUrl;
    this.secret = options.secret;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(payload: Record<string, unknown>): Promise<void> {
    const body: Record<string, unknown> = { ...payload };
    if (this.secret) {
      const timestamp = Math.floor(Date.now() / 1000);
      body.timestamp = timestamp;
      body.sign = sign(timestamp, this.secret);
    }

    let response: Awaited<ReturnType<typeof fetch>>;
    try {
      response = await fetch(this.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new Error("feishu network error", { cause: error });
    }

    if (response.status !== 200) {
      throw new Error(`feishu http error: ${response.status}`, { cause: await response.text() });
    }

    const result = (await response.json()) as FeishuResponse;
    if (result.StatusCode !== 0) {
      throw new FeishuError(result.StatusCode ?? -1, result.StatusMessage ?? "unknown error");
    }
  }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/client.test.ts`
Expected: 4 passed

- [ ] **Step 5: Commit**

```bash
git add src/feishu/client.ts tests/client.test.ts
git commit -m "feat: add feishu webhook client with signing"
```

---

### Task 5: Express 应用装配 + 路由 + 入口

**Files:**
- Create: `src/config.ts`
- Create: `src/app.ts`
- Create: `src/routes/messages.ts`
- Modify: `src/server.ts`（替换 Task 1 的 stub）
- Test: `tests/api.test.ts`

**Interfaces:**
- Consumes: `FeishuClient`、`FeishuError`（`src/feishu/client.ts`）、`sendMessageSchema`、`formatZodError`（`src/schemas.ts`）、`toFeishuPayload`（`src/feishu/convert.ts`）
- Produces:
  - `export function loadConfig(env: NodeJS.ProcessEnv): { webhookUrl: string; secret?: string; port: number }` —— 校验失败抛 Error
  - `export function createApp(client: FeishuClient): express.Express`
  - `src/server.ts`：`import "dotenv/config"` 后加载配置、创建 client 与 app、监听端口

- [ ] **Step 1: 写失败测试**

`tests/api.test.ts`:

```ts
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { createApp } from "../src/app.js";
import { FeishuClient } from "../src/feishu/client.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

describe("POST /api/v1/messages", () => {
  let agent: MockAgent;
  let client: FeishuClient;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    app = createApp(client);
  });

  afterEach(() => {
    agent.close();
  });

  it("sends text and returns 200", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });

    const sent = JSON.parse(pool.interceptors[0].calls[0].body as string);
    expect(sent).toEqual({ msg_type: "text", content: { text: "hello" } });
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
    expect(res.body.detail).toBe("19001: key not exist");
  });

  it("returns 502 on network failure", async () => {
    const failingClient = new FeishuClient({
      webhookUrl: "https://unreachable.invalid/hook/x",
      timeoutMs: 50,
    });
    const failingApp = createApp(failingClient);
    const res = await request(failingApp).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("feishu_error");
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/api.test.ts`
Expected: FAIL，`Cannot find module '../src/app.js'`

- [ ] **Step 3: 写实现**

`src/config.ts`:

```ts
import { z } from "zod";

const envSchema = z.object({
  FEISHU_WEBHOOK_URL: z.string().url(),
  FEISHU_WEBHOOK_SECRET: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
});

export interface Config {
  webhookUrl: string;
  secret?: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`invalid environment: ${parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")}`);
  }
  return {
    webhookUrl: parsed.data.FEISHU_WEBHOOK_URL,
    secret: parsed.data.FEISHU_WEBHOOK_SECRET || undefined,
    port: parsed.data.PORT,
  };
}
```

`src/routes/messages.ts`:

```ts
import { Router } from "express";
import type { FeishuClient } from "../feishu/client.js";
import { FeishuError } from "../feishu/client.js";
import { toFeishuPayload } from "../feishu/convert.js";
import { formatZodError, sendMessageSchema } from "../schemas.js";

export function createMessagesRouter(client: FeishuClient): Router {
  const router = Router();

  router.post("/api/v1/messages", async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "validation_error", detail: formatZodError(parsed.error) });
      return;
    }

    try {
      await client.send(toFeishuPayload(parsed.data));
      res.json({ success: true });
    } catch (error) {
      if (error instanceof FeishuError) {
        res.status(502).json({ error: "feishu_error", detail: `${error.statusCode}: ${error.statusMessage}` });
        return;
      }
      res.status(502).json({ error: "feishu_error", detail: error instanceof Error ? error.message : "unknown error" });
    }
  });

  return router;
}
```

`src/app.ts`:

```ts
import express from "express";
import type { FeishuClient } from "./feishu/client.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(client: FeishuClient): express.Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(client));

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid_json", detail: "malformed JSON body" });
      return;
    }
    res.status(500).json({ error: "internal_error", detail: "unexpected error" });
  });

  return app;
}
```

替换 `src/server.ts`：

```ts
import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { FeishuClient } from "./feishu/client.js";

const config = loadConfig(process.env);

const client = new FeishuClient({
  webhookUrl: config.webhookUrl,
  secret: config.secret,
});

const app = createApp(client);

app.listen(config.port, () => {
  console.log(`notifier listening on :${config.port}`);
});
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/api.test.ts`
Expected: 5 passed

- [ ] **Step 5: 全量回归**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过（lint 对 `_req`、`_next` 前缀参数无告警）

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "feat: wire express app with message route and entrypoint"
```

---

### Task 6: 日志与 README

**Files:**
- Modify: `src/app.ts`（加 pino-http）
- Modify: `src/server.ts`（传 logger）
- Create: `README.md`

**Interfaces:**
- Consumes: `createApp(client)` 签名不变
- Produces: 请求级日志（方法、路径、状态码、耗时）；README 说明环境变量与 curl 示例

- [ ] **Step 1: 修改 app.ts 与 server.ts**

`src/app.ts`（在 import 后加 pino-http）：

```ts
import express from "express";
import pinoHttp from "pino-http";
import type { FeishuClient } from "./feishu/client.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(client: FeishuClient): express.Express {
  const app = express();
  app.use(pinoHttp({ autoLogging: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(client));

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const logger = req.log ?? console;
    logger.error(err);
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid_json", detail: "malformed JSON body" });
      return;
    }
    res.status(500).json({ error: "internal_error", detail: "unexpected error" });
  });

  return app;
}
```

- [ ] **Step 2: 写 README.md**

```markdown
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
```

- [ ] **Step 3: 验证**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过

- [ ] **Step 4: Commit**

```bash
git add README.md src
git commit -m "feat: add request logging and readme"
```

---

### Task 7: 最终验证

- [ ] **Step 1: 全量检查**

Run: `npm run typecheck && npm test && npm run lint`
Expected: 全部通过，无告警

- [ ] **Step 2: 手工冒烟（可选，有真实 webhook 时）**

Run: `PORT=3999 FEISHU_WEBHOOK_URL=<真实URL> npm run dev`，然后：
```bash
curl -X POST http://localhost:3999/api/v1/messages -H 'Content-Type: application/json' -d '{"type":"text","text":"hello from notifier"}'
```
Expected: 飞书群收到消息

- [ ] **Step 3: 收尾**

Run: `git status` 确认工作区干净，`git log --oneline` 应有 7 个提交
