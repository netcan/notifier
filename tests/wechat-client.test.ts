import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-client-"));

let clientMod: typeof import("../src/wechat/client.js");

function seedAccount(id: string, token: string, userId?: string): void {
  const root = path.join(stateDir, "openclaw-weixin");
  fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
  fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify([id]));
  fs.writeFileSync(
    path.join(root, "accounts", `${id}.json`),
    JSON.stringify({ token, baseUrl: "https://ilinkai.weixin.qq.com", ...(userId ? { userId } : {}) }),
  );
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

  it("throws not_logged_in when no account", async () => {
    const client = new clientMod.WechatClient({ onStaleToken: vi.fn() });
    await expect(client.send("hi")).rejects.toMatchObject({
      name: "WechatError",
      kind: "not_logged_in",
    });
  });

  it("hasToken is true after seeding an account", () => {
    seedAccount("bot-1-im.bot", "tok123");
    const client = new clientMod.WechatClient({ onStaleToken: () => {} });
    expect(client.hasToken()).toBe(true);
  });

  it("sends text and resolves on ret=0", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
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
    await expect(client.send("hi")).resolves.toBeUndefined();
    expect(onStaleToken).not.toHaveBeenCalled();

    const msg = captured.msg as Record<string, unknown>;
    expect(msg.to_user_id).toBe("ou_scan_user@im.wechat");
    const items = msg.item_list as Array<Record<string, unknown>>;
    expect(items[0]?.text_item).toEqual({ text: "hi" });
  });

  it("throws send_failed when account has no userId", async () => {
    seedAccount("bot-1-im.bot", "tok123");
    const client = new clientMod.WechatClient({ onStaleToken: vi.fn() });
    await expect(client.send("hi")).rejects.toMatchObject({
      name: "WechatError",
      kind: "send_failed",
    });
  });

  it("triggers onStaleToken and throws stale_token on ret=-14", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: -14, errmsg: "stale token" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi")).rejects.toMatchObject({
      name: "WechatError",
      kind: "stale_token",
    });
    expect(onStaleToken).toHaveBeenCalledTimes(1);
  });

  it("reports expired context without relogin when iLink returns ret=-2 prepare failed", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: -2, errmsg: "prepare failed" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi")).rejects.toMatchObject({
      name: "WechatError",
      kind: "context_expired",
    });
    expect(onStaleToken).not.toHaveBeenCalled();
  });

  it("reports expired context when ret=-2 has no error message", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: -2 });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi")).rejects.toMatchObject({ kind: "context_expired" });
    expect(onStaleToken).not.toHaveBeenCalled();
  });

  it("does not relogin for unrelated ret=-2 errors", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: -2, errmsg: "invalid payload" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi")).rejects.toMatchObject({ kind: "send_failed" });
    expect(onStaleToken).not.toHaveBeenCalled();
  });

  it("throws send_failed on other iLink errors without stale trigger", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    pool.intercept({
      path: "/ilink/bot/sendmessage",
      method: "POST",
    }).reply(200, { ret: 9, errmsg: "rate limited" });

    const onStaleToken = vi.fn();
    const client = new clientMod.WechatClient({ onStaleToken });
    await expect(client.send("hi")).rejects.toMatchObject({
      name: "WechatError",
      kind: "send_failed",
    });
    expect(onStaleToken).not.toHaveBeenCalled();
  });

  it("throws send_failed on network failure", async () => {
    seedAccount("bot-1-im.bot", "tok123", "ou_scan_user@im.wechat");
    const client = new clientMod.WechatClient({ onStaleToken: vi.fn(), timeoutMs: 50 });
    await expect(client.send("hi")).rejects.toMatchObject({ name: "WechatError", kind: "send_failed" });
  });
});
