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
