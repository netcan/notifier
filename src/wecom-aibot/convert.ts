import type { SendMessageBody } from "../schemas.js";
import { toWechatText } from "../wechat/convert.js";

export class WecomAibotUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WecomAibotUnsupportedError";
  }
}

export function toWecomAibotPayload(body: SendMessageBody): Record<string, unknown> {
  switch (body.type) {
    case "text":
      return { msgtype: "markdown", markdown: { content: body.text } };
    case "markdown":
      return { msgtype: "markdown", markdown: { content: body.markdown } };
    case "post":
    case "card":
      return { msgtype: "markdown", markdown: { content: toWechatText(body) } };
    case "image":
      throw new WecomAibotUnsupportedError("image messages require uploadMedia and are not supported by this API");
  }
}
