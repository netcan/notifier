import { describe, expect, it, vi } from "vitest";
import { buildWechatLoginMarkdown, createWechatQrDisplay } from "../src/wechat/qr-notifier.js";

describe("wechat QR notifier", () => {
  it("shows the QR in the terminal and sends only the login link to Feishu", async () => {
    const displayTerminal = vi.fn();
    const sendFeishuMarkdown = vi.fn().mockResolvedValue(undefined);
    const onSent = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal,
      sendFeishuMarkdown,
      onSent,
    });

    await expect(display("https://qr.example.com/login")).resolves.toBeUndefined();
    expect(displayTerminal).toHaveBeenCalledWith("https://qr.example.com/login");
    expect(sendFeishuMarkdown).toHaveBeenCalledWith(
      expect.stringContaining("[打开微信重新登录](https://qr.example.com/login)"),
    );
    expect(sendFeishuMarkdown).toHaveBeenCalledWith(expect.not.stringContaining("```"));
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("keeps the login flow alive when Feishu delivery fails", async () => {
    const onError = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal: vi.fn(),
      sendFeishuMarkdown: vi.fn().mockRejectedValue(new Error("webhook unavailable")),
      onError,
    });

    await expect(display("https://qr.example.com/login")).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("only displays in the terminal when Feishu is not configured", async () => {
    const displayTerminal = vi.fn();
    const display = createWechatQrDisplay({ displayTerminal });

    await display("https://qr.example.com/login");
    expect(displayTerminal).toHaveBeenCalledTimes(1);
  });

  it("builds a link-only Feishu message", () => {
    const markdown = buildWechatLoginMarkdown("https://qr.example.com/login");
    expect(markdown).not.toContain("```");
    expect(markdown).toContain("[打开微信重新登录](https://qr.example.com/login)");
  });
});
