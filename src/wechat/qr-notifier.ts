import { displayQRCode } from "./vendor/auth/login-qr.js";

export interface WechatQrDisplayOptions {
  displayTerminal?: (url: string) => void | Promise<void>;
  sendFeishuMarkdown?: (markdown: string) => Promise<void>;
  renderQr?: (url: string) => Promise<string>;
  onError?: (error: unknown) => void;
  onSent?: () => void;
}

export async function renderQrForMarkdown(url: string): Promise<string> {
  const qrTerminal = await import("qrcode-terminal");
  return new Promise((resolve, reject) => {
    try {
      qrTerminal.default.generate(url, { small: true }, resolve);
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function buildWechatLoginMarkdown(url: string, qr?: string): string {
  const lines = [
    "# 🔐 微信通知通道需要重新登录",
    "",
    "> 原微信会话已失效，请在 10 分钟内使用微信扫码。",
  ];
  if (qr) {
    lines.push("", "```", qr, "```");
  }
  lines.push("", `[二维码无法识别时，打开备用登录链接](${url})`);
  return lines.join("\n");
}

export function createWechatQrDisplay(options: WechatQrDisplayOptions = {}) {
  const displayTerminal = options.displayTerminal ?? displayQRCode;
  const renderQr = options.renderQr ?? renderQrForMarkdown;
  const onError = options.onError ?? ((error: unknown) => console.error("wechat QR notification failed:", error));

  return async (url: string): Promise<void> => {
    await displayTerminal(url);
    if (!options.sendFeishuMarkdown) return;

    let qr: string | undefined;
    try {
      qr = await renderQr(url);
    } catch (error) {
      onError(error);
    }

    try {
      await options.sendFeishuMarkdown(buildWechatLoginMarkdown(url, qr));
      options.onSent?.();
    } catch (error) {
      onError(error);
    }
  };
}
