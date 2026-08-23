import { describe, expect, it } from "vitest";
import { formatZodError, sendMessageSchema } from "../src/schemas.js";

describe("sendMessageSchema", () => {
  it("accepts text", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "hello" }).success).toBe(true);
  });

  it("accepts markdown", () => {
    expect(sendMessageSchema.safeParse({ type: "markdown", markdown: "**hi**" }).success).toBe(true);
  });

  it("accepts post", () => {
    expect(sendMessageSchema.safeParse({ type: "post", content: { zh_cn: { title: "t", content: [] } } }).success).toBe(true);
  });

  it("accepts image", () => {
    expect(sendMessageSchema.safeParse({ type: "image", imageKey: "img_v2_x" }).success).toBe(true);
  });

  it("accepts card", () => {
    expect(sendMessageSchema.safeParse({ type: "card", card: { config: {} } }).success).toBe(true);
  });

  it("rejects unknown type", () => {
    expect(sendMessageSchema.safeParse({ type: "video", text: "x" }).success).toBe(false);
  });

  it("rejects missing field for type", () => {
    expect(sendMessageSchema.safeParse({ type: "text" }).success).toBe(false);
  });

  it("rejects empty text", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "" }).success).toBe(false);
  });
});

describe("formatZodError", () => {
  it("formats field errors", () => {
    const result = sendMessageSchema.safeParse({ type: "text" });
    if (result.success) throw new Error("expected failure");
    expect(formatZodError(result.error)).toContain("text");
  });
});

describe("channel field", () => {
  it("defaults channel to all", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.channel).toBe("all");
  });

  it("accepts explicit channel", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "wechat" });
    expect(parsed.success).toBe(true);
  });

  it("accepts the WeCom AI Bot channel", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "wecom-aibot" }).success).toBe(true);
  });

  it("accepts the email channel", () => {
    expect(sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "email" }).success).toBe(true);
  });

  it("rejects invalid channel", () => {
    const parsed = sendMessageSchema.safeParse({ type: "text", text: "hello", channel: "telegram" });
    expect(parsed.success).toBe(false);
  });
});
