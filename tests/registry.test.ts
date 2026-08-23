import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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

  it("builds a WeCom AI Bot channel without opening a connection", () => {
    const { channels, wecomAibot } = registry.buildChannels(
      makeConfig({ wecomAibot: { botId: "bot-id", secret: "bot-secret", chatId: "alice" } }),
    );
    expect(channels.wecomAibot?.id).toBe("wecom-aibot");
    expect(wecomAibot).toBeDefined();
    expect(channels.wecomAibot?.isAvailable()).toBe(false);
  });

  it("builds an email channel when SMTP is configured", () => {
    const { channels } = registry.buildChannels(
      makeConfig({
        email: {
          host: "smtp.163.com",
          port: 465,
          secure: true,
          user: "notifier@163.com",
          password: "authorization-code",
          from: "notifier@163.com",
          to: "receiver@example.com",
        },
      }),
    );
    expect(channels.email?.id).toBe("email");
    expect(channels.email?.isAvailable()).toBe(true);
  });

  it("wechat channel sends text through the real client", async () => {
    const root = path.join(stateDir, "openclaw-weixin");
    fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
    fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify(["bot-1-im.bot"]));
    fs.writeFileSync(
      path.join(root, "accounts", "bot-1-im.bot.json"),
      JSON.stringify({ token: "tok123", baseUrl: "https://ilinkai.weixin.qq.com", userId: "ou_scan_user@im.wechat" }),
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
    await channels.wechat!.send({ type: "text", text: "hello" });

    const msg = captured.msg as Record<string, unknown>;
    expect(msg.to_user_id).toBe("ou_scan_user@im.wechat");
    const items = msg.item_list as Array<Record<string, unknown>>;
    expect(items[0]?.text_item).toEqual({ text: "hello" });
    agent.close();
  });

  it("notifies Feishu once instead of relogin when WeChat context expires", async () => {
    const root = path.join(stateDir, "openclaw-weixin");
    fs.mkdirSync(path.join(root, "accounts"), { recursive: true });
    fs.writeFileSync(path.join(root, "accounts.json"), JSON.stringify(["bot-1-im.bot"]));
    fs.writeFileSync(
      path.join(root, "accounts", "bot-1-im.bot.json"),
      JSON.stringify({ token: "tok123", baseUrl: "https://ilinkai.weixin.qq.com", userId: "ou_scan_user@im.wechat" }),
    );

    const agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    const wechatPool = agent.get("https://ilinkai.weixin.qq.com");
    for (let index = 0; index < 2; index += 1) {
      wechatPool.intercept({ path: "/ilink/bot/sendmessage", method: "POST" }).reply(200, {
        ret: -2,
        errmsg: "prepare failed",
      });
    }
    let feishuNotice: Record<string, unknown> | undefined;
    agent
      .get("https://open.feishu.cn")
      .intercept({ path: "/hook/x", method: "POST" })
      .reply((request) => {
        feishuNotice = JSON.parse(request.body as string) as Record<string, unknown>;
        return { statusCode: 200, data: JSON.stringify({ StatusCode: 0, StatusMessage: "success" }) };
      });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { channels, wechatLogin } = registry.buildChannels(makeConfig({ wechat: { autoLogin: true } }));
    await expect(channels.wechat!.send({ type: "text", text: "hello" })).rejects.toMatchObject({
      kind: "context_expired",
    });
    await expect(channels.wechat!.send({ type: "text", text: "hello again" })).rejects.toMatchObject({
      kind: "context_expired",
    });

    expect(wechatLogin?.getStatus()).not.toBe("logging_in");
    expect(feishuNotice?.msg_type).toBe("interactive");
    expect(JSON.stringify(feishuNotice)).toContain('"template":"orange"');
    expect(JSON.stringify(feishuNotice)).toContain('"tag":"hr"');
    expect(JSON.stringify(feishuNotice)).toContain("发送任意一条消息");
    expect(logSpy).toHaveBeenCalledWith("wechat context-expired notice sent to Feishu");
    logSpy.mockRestore();
    await agent.close();
  });
});
