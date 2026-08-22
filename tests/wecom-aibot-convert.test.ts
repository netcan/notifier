import { describe, expect, it } from "vitest";
import { WecomAibotUnsupportedError, toWecomAibotPayload } from "../src/wecom-aibot/convert.js";

describe("toWecomAibotPayload", () => {
  it("converts text to Markdown", () => {
    expect(toWecomAibotPayload({ type: "text", text: "hello" })).toEqual({
      msgtype: "markdown",
      markdown: { content: "hello" },
    });
  });

  it("preserves Markdown", () => {
    expect(toWecomAibotPayload({ type: "markdown", markdown: "**hello**" })).toEqual({
      msgtype: "markdown",
      markdown: { content: "**hello**" },
    });
  });

  it("rejects image keys from another provider", () => {
    expect(() => toWecomAibotPayload({ type: "image", imageKey: "img_v2_x" })).toThrow(
      WecomAibotUnsupportedError,
    );
  });
});
