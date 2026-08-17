import { displayQRCode } from "./vendor/auth/login-qr.js";

export interface WechatQrDisplayOptions {
  displayTerminal?: (url: string) => void | Promise<void>;
  sendFeishuMarkdown?: (markdown: string) => Promise<void>;
  onError?: (error: unknown) => void;
  onSent?: () => void;
}

export function buildWechatLoginMarkdown(url: string): string {
  return [
    "# 🔐 微信通知通道需要重新登录",
    "",
    "> 原微信会话已失效，请及时打开下面的临时链接重新登录。",
    "",
    `[打开微信重新登录](${url})`,
  ].join("\n");
}

export function createWechatQrDisplay(options: WechatQrDisplayOptions = {}) {
  const displayTerminal = options.displayTerminal ?? displayQRCode;
  const onError = options.onError ?? ((error: unknown) => console.error("wechat login link notification failed:", error));

  return async (url: string): Promise<void> => {
    await displayTerminal(url);
    if (!options.sendFeishuMarkdown) return;

    try {
      await options.sendFeishuMarkdown(buildWechatLoginMarkdown(url));
      options.onSent?.();
    } catch (error) {
      onError(error);
    }
  };
}
