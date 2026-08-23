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
    const cfg = loadConfig({ WECHAT_STATE_DIR: "/tmp/wx", WECHAT_AUTO_LOGIN: "false" });
    expect(cfg.wechat?.autoLogin).toBe(false);
  });

  it("accepts WeCom AI Bot config", () => {
    const cfg = loadConfig({
      WECOM_AIBOT_BOT_ID: "bot-id",
      WECOM_AIBOT_SECRET: "bot-secret",
      WECOM_AIBOT_CHAT_ID: "alice",
    });
    expect(cfg.wecomAibot).toEqual({ botId: "bot-id", secret: "bot-secret", chatId: "alice" });
  });

  it("rejects partial WeCom AI Bot config", () => {
    expect(() => loadConfig({ WECOM_AIBOT_BOT_ID: "bot-id" })).toThrow(/WECOM_AIBOT_SECRET/);
    expect(() => loadConfig({ WECOM_AIBOT_CHAT_ID: "alice" })).toThrow(/WECOM_AIBOT_BOT_ID/);
  });

  it("allows connecting a WeCom AI Bot before a notification target is known", () => {
    const cfg = loadConfig({ WECOM_AIBOT_BOT_ID: "bot-id", WECOM_AIBOT_SECRET: "bot-secret" });
    expect(cfg.wecomAibot).toEqual({ botId: "bot-id", secret: "bot-secret", chatId: undefined });
  });

  it("accepts SMTP email config", () => {
    const cfg = loadConfig({
      EMAIL_SMTP_HOST: "smtp.163.com",
      EMAIL_SMTP_USER: "notifier@163.com",
      EMAIL_SMTP_PASSWORD: "authorization-code",
      EMAIL_TO: "receiver@example.com",
    });
    expect(cfg.email).toEqual({
      host: "smtp.163.com",
      port: 465,
      secure: true,
      user: "notifier@163.com",
      password: "authorization-code",
      from: "notifier@163.com",
      to: "receiver@example.com",
    });
  });

  it("rejects partial SMTP email config", () => {
    expect(() => loadConfig({ EMAIL_SMTP_HOST: "smtp.163.com" })).toThrow(/EMAIL_SMTP_USER/);
  });

  it("does not enable wechat from WECHAT_AUTO_LOGIN alone", () => {
    const cfg = loadConfig({ FEISHU_WEBHOOK_URL: "https://open.feishu.cn/hook/x", WECHAT_AUTO_LOGIN: "false" });
    expect(cfg.wechat).toBeUndefined();
  });

  it("rejects config with no channel", () => {
    expect(() => loadConfig({})).toThrow(/at least one channel/i);
  });
});
