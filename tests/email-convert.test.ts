import { describe, expect, it } from "vitest";
import { EmailUnsupportedError, toEmailMessage } from "../src/email/convert.js";

describe("toEmailMessage", () => {
  it("uses Markdown as the text email body", () => {
    expect(toEmailMessage({ type: "markdown", markdown: "**hello**" })).toEqual({
      subject: "Notifier",
      text: "**hello**",
    });
  });

  it("rejects image messages", () => {
    expect(() => toEmailMessage({ type: "image", imageKey: "img_v2_x" })).toThrow(EmailUnsupportedError);
  });
});
