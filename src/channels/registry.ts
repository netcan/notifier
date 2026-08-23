import type { Config } from "../config.js";
import { FeishuClient } from "../feishu/client.js";
import { toFeishuPayload } from "../feishu/convert.js";
import { WechatClient, WechatError } from "../wechat/client.js";
import { toWechatText } from "../wechat/convert.js";
import { WechatLoginManager } from "../wechat/login.js";
import { createWechatQrDisplay } from "../wechat/qr-notifier.js";
import { WecomAibotClient } from "../wecom-aibot/client.js";
import { toWecomAibotPayload } from "../wecom-aibot/convert.js";
import { EmailClient } from "../email/client.js";
import { toEmailMessage } from "../email/convert.js";
import type { Channel, Channels } from "./types.js";

export interface BuiltChannels {
  channels: Channels;
  wechatLogin?: WechatLoginManager;
  wecomAibot?: WecomAibotClient;
}

export function buildWechatContextExpiredCard(): Record<string, unknown> {
  return {
    config: { wide_screen_mode: true },
    header: {
      template: "orange",
      title: { tag: "plain_text", content: "⚠️ 微信主动推送会话已过期" },
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: "**微信登录仍然有效，无需重新扫码。**\n本次微信消息未送达。",
        },
      },
      { tag: "hr" },
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: "请在微信中打开 **ClawBot**，发送任意一条消息以恢复主动推送，然后重新执行本次任务。",
        },
      },
    ],
  };
}

export function buildChannels(config: Config): BuiltChannels {
  const channels: Channels = {};
  let wechatLogin: WechatLoginManager | undefined;
  let feishuClient: FeishuClient | undefined;
  let wechatContextExpiredNotified = false;

  if (config.feishu) {
    feishuClient = new FeishuClient({
      webhookUrl: config.feishu.webhookUrl,
      secret: config.feishu.secret,
    });
    channels.feishu = {
      id: "feishu",
      send: (body) => feishuClient!.send(toFeishuPayload(body)),
      isAvailable: () => true,
    };
  }

  if (config.wechat) {
    const displayQr = createWechatQrDisplay({
      sendFeishuCard: feishuClient
        ? (card) => feishuClient!.send(toFeishuPayload({ channel: "feishu", type: "card", card }))
        : undefined,
      onSent: () => console.log("wechat re-login link sent to Feishu"),
    });
    const login = new WechatLoginManager({ autoLogin: config.wechat.autoLogin, displayQr });
    const client = new WechatClient({
      onStaleToken: () => {
        login.triggerRelogin();
      },
    });
    const notifyContextExpired = async (): Promise<void> => {
      if (wechatContextExpiredNotified) return;
      wechatContextExpiredNotified = true;
      if (!feishuClient) {
        console.warn("wechat context expired; send any message to ClawBot to restore proactive delivery");
        return;
      }
      try {
        await feishuClient.send(
          toFeishuPayload({
            channel: "feishu",
            type: "card",
            card: buildWechatContextExpiredCard(),
          }),
        );
        console.log("wechat context-expired notice sent to Feishu");
      } catch (error) {
        wechatContextExpiredNotified = false;
        console.error("wechat context-expired notification failed:", error);
      }
    };
    const wechatChannel: Channel = {
      id: "wechat",
      send: async (body) => {
        if (!client.hasToken()) {
          throw new WechatError("not_logged_in", "wechat_not_logged_in");
        }
        try {
          await client.send(toWechatText(body));
          wechatContextExpiredNotified = false;
        } catch (error) {
          if (error instanceof WechatError && error.kind === "context_expired") {
            await notifyContextExpired();
          }
          throw error;
        }
      },
      isAvailable: () => login.getStatus() === "logged_in",
    };
    channels.wechat = wechatChannel;
    wechatLogin = login;
  }

  let wecomAibot: WecomAibotClient | undefined;
  if (config.wecomAibot) {
    wecomAibot = new WecomAibotClient(config.wecomAibot);
    channels.wecomAibot = {
      id: "wecom-aibot",
      send: (body) => wecomAibot!.send(toWecomAibotPayload(body)),
      isAvailable: () => wecomAibot!.isAvailable(),
    };
  }

  if (config.email) {
    const client = new EmailClient(config.email);
    channels.email = {
      id: "email",
      send: (body) => client.send(toEmailMessage(body)),
      isAvailable: () => true,
    };
  }

  return { channels, wechatLogin, wecomAibot };
}
