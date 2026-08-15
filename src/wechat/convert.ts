import type { SendMessageBody } from "../schemas.js";
import { StreamingMarkdownFilter } from "./vendor/messaging/markdown-filter.js";

export class WechatUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WechatUnsupportedError";
  }
}

function toPlainText(markdown: string): string {
  const filter = new StreamingMarkdownFilter();
  return filter.feed(markdown) + filter.flush();
}

interface PostItem {
  tag?: string;
  text?: string;
  href?: string;
  user_id?: string;
}

interface PostBlock {
  title?: string;
  content?: unknown[];
}

function postToMarkdown(content: Record<string, unknown>): string {
  const langKey =
    Object.keys(content).find((k) => typeof content[k] === "object" && content[k] !== null) ?? "";
  const block = content[langKey] as PostBlock | undefined;
  if (!block) return "";
  const lines: string[] = [];
  if (block.title) lines.push(`# ${block.title}`);
  for (const raw of block.content ?? []) {
    const item = raw as PostItem;
    if (item.tag === "text" && item.text) lines.push(item.text);
    else if (item.tag === "a" && item.text) lines.push(item.href ? `[${item.text}](${item.href})` : item.text);
    else if (item.tag === "at" && item.user_id) lines.push(`@${item.user_id}`);
  }
  return lines.join("\n");
}

function extractText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.filter((x) => typeof x === "string").join("");
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.content === "string") return obj.content;
  }
  return "";
}

interface CardElement {
  tag?: string;
  text?: unknown;
  content?: unknown;
  elements?: unknown[];
}

function cardToMarkdown(card: Record<string, unknown>): string {
  const lines: string[] = [];
  const header = card.header as { title?: { content?: unknown } } | undefined;
  const title = extractText(header?.title?.content);
  if (title) lines.push(`# ${title}`);
  const elements = Array.isArray(card.elements) ? (card.elements as CardElement[]) : [];
  for (const el of elements) {
    switch (el.tag) {
      case "div":
      case "markdown": {
        const text = extractText(el.text);
        if (text) lines.push(text);
        break;
      }
      case "hr":
        lines.push("---");
        break;
      case "note": {
        const parts = (el.elements ?? [])
          .map((n) => extractText((n as CardElement).content))
          .filter(Boolean);
        if (parts.length) lines.push(parts.join(" "));
        break;
      }
    }
  }
  return lines.join("\n");
}

export function toWechatText(body: SendMessageBody): string {
  switch (body.type) {
    case "text":
      return body.text;
    case "markdown":
      return toPlainText(body.markdown);
    case "post":
      return toPlainText(postToMarkdown(body.content));
    case "card":
      return toPlainText(cardToMarkdown(body.card));
    case "image":
      throw new WechatUnsupportedError("image messages are not supported on wechat channel");
  }
}
