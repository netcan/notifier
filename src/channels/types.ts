import type { SendMessageBody } from "../schemas.js";

export interface Channel {
  readonly id: "feishu" | "wechat";
  send(body: SendMessageBody): Promise<void>;
  isAvailable(): boolean;
}

export interface Channels {
  feishu?: Channel;
  wechat?: Channel;
}
