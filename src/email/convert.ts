import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";
import type { SendMessageBody } from "../schemas.js";
import { toWechatText } from "../wechat/convert.js";

export interface EmailMessage {
  subject: string;
  text: string;
  html?: string;
}

const markdownParser = new Marked({
  breaks: true,
  gfm: true,
  renderer: {
    html: () => "",
  },
});

function renderMarkdown(markdown: string): string {
  const rendered = markdownParser.parse(markdown);
  if (typeof rendered !== "string") {
    throw new Error("markdown renderer returned an unexpected result");
  }

  return sanitizeHtml(rendered, {
    allowedAttributes: {
      a: ["href", "title"],
      code: ["class"],
      img: ["src", "alt", "title", "width", "height"],
      ol: ["start"],
      th: ["align"],
      td: ["align"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowedTags: [
      "a",
      "blockquote",
      "br",
      "code",
      "del",
      "em",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "img",
      "li",
      "ol",
      "p",
      "pre",
      "strong",
      "table",
      "tbody",
      "td",
      "th",
      "thead",
      "tr",
      "ul",
    ],
  });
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
    case "post":
    case "card":
      return { subject: "Notifier", text: toWechatText(body) };
    case "markdown":
      return {
        subject: "Notifier",
        text: toWechatText(body),
        html: renderMarkdown(body.markdown),
      };
    case "image":
      throw new EmailUnsupportedError("image messages are not supported by email channel");
  }
}
