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
