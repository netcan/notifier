import { describe, expect, it } from "vitest";
import { toFeishuPayload } from "../src/feishu/convert.js";

describe("toFeishuPayload", () => {
  it("converts text", () => {
    expect(toFeishuPayload({ type: "text", text: "hello" })).toEqual({
      msg_type: "text",
      content: { text: "hello" },
    });
  });

  it("converts markdown to interactive card", () => {
    expect(toFeishuPayload({ type: "markdown", markdown: "**hi**" })).toEqual({
      msg_type: "interactive",
      card: {
        config: { wide_screen_mode: true },
        elements: [{ tag: "div", text: { tag: "lark_md", content: "**hi**" } }],
      },
    });
  });

  it("converts post", () => {
    const content = { zh_cn: { title: "t", content: [] } };
    expect(toFeishuPayload({ type: "post", content })).toEqual({
      msg_type: "post",
      content: { post: content },
    });
  });

  it("converts image", () => {
    expect(toFeishuPayload({ type: "image", imageKey: "img_v2_x" })).toEqual({
      msg_type: "image",
      content: { image_key: "img_v2_x" },
    });
  });

  it("converts card", () => {
    const card = { config: { wide_screen_mode: true }, elements: [] };
    expect(toFeishuPayload({ type: "card", card })).toEqual({
      msg_type: "interactive",
      card,
    });
  });
});
