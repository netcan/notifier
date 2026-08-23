import type { SendMessageBody } from "../schemas.js";
import { toWechatText } from "../wechat/convert.js";

export interface EmailMessage {
  subject: string;
  text: string;
}

export class EmailUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailUnsupportedError";
  }
}

export function toEmailMessage(body: SendMessageBody): EmailMessage {
  switch (body.type) {
    case "text":
    case "markdown":
    case "post":
    case "card":
      return { subject: "Notifier", text: toWechatText(body) };
    case "image":
      throw new EmailUnsupportedError("image messages are not supported by email channel");
  }
}
