import { describe, expect, it } from "vitest";
import { EmailUnsupportedError, toEmailMessage } from "../src/email/convert.js";

describe("toEmailMessage", () => {
  it("renders Markdown as a rich HTML email while retaining a text fallback", () => {
    const message = toEmailMessage({
      type: "markdown",
      markdown: "# Status\n\n**Ready** with [details](https://example.com).",
    });

    expect(message).toMatchObject({
      subject: "Notifier",
      text: "# Status\n\n**Ready** with [details](https://example.com).",
    });
    expect(message.html).toContain("<h1>Status</h1>");
    expect(message.html).toContain("<strong>Ready</strong>");
    expect(message.html).toContain('<a href="https://example.com">details</a>');
  });

  it("strips raw HTML and unsafe links from Markdown email", () => {
    const message = toEmailMessage({
      type: "markdown",
      markdown: "<script>alert(1)</script> [bad](javascript:alert(1))",
    });

    expect(message.html).not.toContain("script");
    expect(message.html).not.toContain("javascript:");
  });

  it("rejects image messages", () => {
    expect(() => toEmailMessage({ type: "image", imageKey: "img_v2_x" })).toThrow(EmailUnsupportedError);
  });
});
