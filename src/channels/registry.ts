import type { Config } from "../config.js";
import { FeishuClient } from "../feishu/client.js";
import { toFeishuPayload } from "../feishu/convert.js";
import { WechatClient, WechatError } from "../wechat/client.js";
import { toWechatText } from "../wechat/convert.js";
import { WechatLoginManager } from "../wechat/login.js";
import { createWechatQrDisplay } from "../wechat/qr-notifier.js";
import type { Channel, Channels } from "./types.js";

export interface BuiltChannels {
  channels: Channels;
  wechatLogin?: WechatLoginManager;
}

export function buildChannels(config: Config): BuiltChannels {
  const channels: Channels = {};
  let wechatLogin: WechatLoginManager | undefined;
  let feishuClient: FeishuClient | undefined;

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
      sendFeishuMarkdown: feishuClient
        ? (markdown) => feishuClient!.send(toFeishuPayload({ channel: "feishu", type: "markdown", markdown }))
        : undefined,
      onSent: () => console.log("wechat re-login link sent to Feishu"),
    });
    const login = new WechatLoginManager({ autoLogin: config.wechat.autoLogin, displayQr });
    const client = new WechatClient({
      onStaleToken: () => {
        login.triggerRelogin();
      },
    });
    const wechatChannel: Channel = {
      id: "wechat",
      send: async (body) => {
        if (!client.hasToken()) {
          throw new WechatError("not_logged_in", "wechat_not_logged_in");
        }
        await client.send(toWechatText(body));
      },
      isAvailable: () => login.getStatus() === "logged_in",
    };
    channels.wechat = wechatChannel;
    wechatLogin = login;
  }

  return { channels, wechatLogin };
}
