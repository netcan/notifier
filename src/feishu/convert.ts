import type { SendMessageBody } from "../schemas.js";

export function toFeishuPayload(body: SendMessageBody): Record<string, unknown> {
  switch (body.type) {
    case "text":
      return { msg_type: "text", content: { text: body.text } };
    case "markdown":
      return {
        msg_type: "interactive",
        card: {
          config: { wide_screen_mode: true },
          elements: [{ tag: "div", text: { tag: "lark_md", content: body.markdown } }],
        },
      };
    case "post":
      return { msg_type: "post", content: { post: body.content } };
    case "image":
      return { msg_type: "image", content: { image_key: body.imageKey } };
    case "card":
      return { msg_type: "interactive", card: body.card };
  }
}
