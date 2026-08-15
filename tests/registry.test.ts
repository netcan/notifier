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
});
