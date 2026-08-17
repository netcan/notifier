import { describe, expect, it, vi } from "vitest";
import { buildWechatLoginMarkdown, createWechatQrDisplay } from "../src/wechat/qr-notifier.js";

describe("wechat QR notifier", () => {
  it("shows the QR in the terminal and sends a scannable copy to Feishu", async () => {
    const displayTerminal = vi.fn();
    const sendFeishuMarkdown = vi.fn().mockResolvedValue(undefined);
    const onSent = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal,
      sendFeishuMarkdown,
      renderQr: async () => "██▀\n  ▄",
      onSent,
    });

    await expect(display("https://qr.example.com/login")).resolves.toBeUndefined();
    expect(displayTerminal).toHaveBeenCalledWith("https://qr.example.com/login");
    expect(sendFeishuMarkdown).toHaveBeenCalledWith(
      expect.stringContaining("```\n██▀\n  ▄\n```"),
    );
    expect(sendFeishuMarkdown).toHaveBeenCalledWith(
      expect.stringContaining("[二维码无法识别时，打开备用登录链接](https://qr.example.com/login)"),
    );
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("keeps the login flow alive when Feishu delivery fails", async () => {
    const onError = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal: vi.fn(),
      sendFeishuMarkdown: vi.fn().mockRejectedValue(new Error("webhook unavailable")),
      renderQr: async () => "qr",
      onError,
    });

    await expect(display("https://qr.example.com/login")).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("only displays in the terminal when Feishu is not configured", async () => {
    const displayTerminal = vi.fn();
    const renderQr = vi.fn();
    const display = createWechatQrDisplay({ displayTerminal, renderQr });

    await display("https://qr.example.com/login");
    expect(displayTerminal).toHaveBeenCalledTimes(1);
    expect(renderQr).not.toHaveBeenCalled();
  });

  it("falls back to a login link when QR rendering fails", () => {
    const markdown = buildWechatLoginMarkdown("https://qr.example.com/login");
    expect(markdown).not.toContain("```");
    expect(markdown).toContain("https://qr.example.com/login");
  });
});
