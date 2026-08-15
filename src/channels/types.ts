import type { SendMessageBody } from "../schemas.js";

export interface SendOptions {
  to?: string;
}

export interface Channel {
  readonly id: "feishu" | "wechat";
  send(body: SendMessageBody, opts: SendOptions): Promise<void>;
  isAvailable(): boolean;
}

export interface Channels {
  feishu?: Channel;
  wechat?: Channel;
}
