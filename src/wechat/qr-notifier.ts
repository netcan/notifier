import { displayQRCode } from "./vendor/auth/login-qr.js";

export interface WechatQrDisplayOptions {
  displayTerminal?: (url: string) => void | Promise<void>;
  sendFeishuCard?: (card: Record<string, unknown>) => Promise<void>;
  onError?: (error: unknown) => void;
  onSent?: () => void;
}

export function buildWechatLoginCard(url: string): Record<string, unknown> {
  return {
    config: { wide_screen_mode: true },
    header: {
      template: "red",
      title: { tag: "plain_text", content: "🔐 微信通知通道需要重新登录" },
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: "**原微信登录凭证已失效。**\n请及时使用下面的临时链接重新登录。",
        },
      },
      { tag: "hr" },
      {
        tag: "action",
        actions: [
          {
            tag: "button",
            type: "primary",
            text: { tag: "plain_text", content: "打开微信重新登录" },
            url,
          },
        ],
      },
    ],
  };
}

export function createWechatQrDisplay(options: WechatQrDisplayOptions = {}) {
  const displayTerminal = options.displayTerminal ?? displayQRCode;
  const onError = options.onError ?? ((error: unknown) => console.error("wechat login link notification failed:", error));

  return async (url: string): Promise<void> => {
    await displayTerminal(url);
    if (!options.sendFeishuCard) return;

    try {
      await options.sendFeishuCard(buildWechatLoginCard(url));
      options.onSent?.();
    } catch (error) {
      onError(error);
    }
  };
}
