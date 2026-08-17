import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  let qrRequestBodies: Array<{ local_token_list?: string[] }>;

  function seedAccount(id = "bot-old-im.bot", token = "old-token"): void {
    const root = path.join(stateDir, "openclaw-weixin");
    fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
    fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify([id]));
    fs.writeFileSync(path.join(root, "accounts", `${id}.json`), JSON.stringify({ token }));
  }

  function mockQrFlow(opts: { waitFirst?: boolean; expiredFirst?: boolean; confirmed?: boolean } = {}) {
    const pool = agent.get("https://ilinkai.weixin.qq.com");
    qrFetchCount = 0;
    qrRequestBodies = [];
    pool.intercept({
      path: /\/ilink\/bot\/get_bot_qrcode/,
      method: "POST",
    }).reply((request) => {
      qrFetchCount += 1;
      qrRequestBodies.push(JSON.parse(request.body as string) as { local_token_list?: string[] });
      return {
        statusCode: 200,
        data: JSON.stringify({
          qrcode: `q${qrFetchCount}`,
          qrcode_img_content:
            qrFetchCount === 1 ? "https://qr.example.com/x" : "https://qr.example.com/x-refreshed",
        }),
      };
    }).persist();
    if (opts.confirmed === false) {
      pool.intercept({
        path: /\/ilink\/bot\/get_qrcode_status/,
        method: "GET",
      }).reply(200, { status: "wait" });
    } else if (opts.waitFirst || opts.expiredFirst) {
      const replies = [
        { status: opts.expiredFirst ? "expired" : "wait" },
        { status: "confirmed", bot_token: "bt1", ilink_bot_id: "bot-1@im.bot", baseurl: "https://ilinkai.weixin.qq.com", ilink_user_id: "u1" },
      ];
      let i = 0;
      pool.intercept({
        path: /\/ilink\/bot\/get_qrcode_status/,
        method: "GET",
      }).reply(() => {
        const r = replies[i] ?? replies[replies.length - 1]!;
        i += 1;
        return { statusCode: 200, data: JSON.stringify(r) };
      }).persist();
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
    seedAccount("bot-1-im.bot", "tok123");

    const manager = new loginMod.WechatLoginManager({ autoLogin: true });
    await expect(manager.ensureLoggedIn()).resolves.toBe(true);
    expect(manager.getStatus()).toBe("logged_in");
  });

  it("token path works regardless of autoLogin", async () => {
    seedAccount("bot-1-im.bot", "tok123");

    const manager = new loginMod.WechatLoginManager({ autoLogin: false });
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

  it("forwards refreshed QR codes through the configured display callback", async () => {
    mockQrFlow({ expiredFirst: true });
    const displayQr = vi.fn();
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 60_000, displayQr });

    await expect(manager.ensureLoggedIn()).resolves.toBe(true);
    expect(displayQr).toHaveBeenNthCalledWith(1, "https://qr.example.com/x");
    expect(displayQr).toHaveBeenNthCalledWith(2, "https://qr.example.com/x-refreshed");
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

  it("excludes stale local tokens from relogin QR requests and refreshes", async () => {
    seedAccount();
    mockQrFlow({ expiredFirst: true });
    const manager = new loginMod.WechatLoginManager({ autoLogin: true, timeoutMs: 60_000, displayQr: vi.fn() });

    manager.triggerRelogin();
    await vi.waitFor(
      () => {
        expect(manager.getStatus()).toBe("logged_in");
      },
      { timeout: 2_500 },
    );
    expect(qrRequestBodies).toHaveLength(2);
    expect(qrRequestBodies.every((body) => body.local_token_list?.length === 0)).toBe(true);
  });

  it("recovers from displayQr errors without unhandled rejection", async () => {
    mockQrFlow({});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const manager = new loginMod.WechatLoginManager({
      autoLogin: true,
      timeoutMs: 60_000,
      displayQr: () => {
        throw new Error("qr display failed");
      },
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      manager.triggerRelogin();
      await vi.waitFor(() => {
        expect(manager.getStatus()).toBe("not_logged_in");
      });
      expect(unhandled).toHaveLength(0);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", onUnhandled);
      errorSpy.mockRestore();
    }
  });
});
