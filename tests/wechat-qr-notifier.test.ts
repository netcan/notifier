import { describe, expect, it, vi } from "vitest";
import { buildWechatLoginCard, createWechatQrDisplay } from "../src/wechat/qr-notifier.js";

describe("wechat QR notifier", () => {
  it("shows the QR in the terminal and sends only the login link to Feishu", async () => {
    const displayTerminal = vi.fn();
    const sendFeishuCard = vi.fn().mockResolvedValue(undefined);
    const onSent = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal,
      sendFeishuCard,
      onSent,
    });

    await expect(display("https://qr.example.com/login")).resolves.toBeUndefined();
    expect(displayTerminal).toHaveBeenCalledWith("https://qr.example.com/login");
    expect(sendFeishuCard).toHaveBeenCalledWith(
      expect.objectContaining({
        header: expect.objectContaining({ template: "red" }),
      }),
    );
    expect(JSON.stringify(sendFeishuCard.mock.calls[0]?.[0])).toContain("https://qr.example.com/login");
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it("keeps the login flow alive when Feishu delivery fails", async () => {
    const onError = vi.fn();
    const display = createWechatQrDisplay({
      displayTerminal: vi.fn(),
      sendFeishuCard: vi.fn().mockRejectedValue(new Error("webhook unavailable")),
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

  it("builds a structured Feishu card with a login button", () => {
    const card = buildWechatLoginCard("https://qr.example.com/login");
    const serialized = JSON.stringify(card);
    expect(serialized).toContain('"template":"red"');
    expect(serialized).toContain('"tag":"button"');
    expect(serialized).toContain('"type":"primary"');
    expect(serialized).toContain('"url":"https://qr.example.com/login"');
  });
});
