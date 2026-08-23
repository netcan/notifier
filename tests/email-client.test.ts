import { describe, expect, it, vi } from "vitest";
import { EmailClient, type EmailTransportOptions } from "../src/email/client.js";

describe("EmailClient", () => {
  it("sends a message through the configured SMTP transport", async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-id" });
    let transportOptions: EmailTransportOptions | undefined;
    const client = new EmailClient(
      {
        host: "smtp.163.com",
        port: 465,
        secure: true,
        user: "notifier@163.com",
        password: "authorization-code",
        from: "Notifier <notifier@163.com>",
        to: "receiver@example.com",
      },
      (options) => {
        transportOptions = options;
        return { sendMail };
      },
    );

    await client.send({ subject: "Notifier", text: "hello", html: "<p>hello</p>" });

    expect(transportOptions).toEqual({
      host: "smtp.163.com",
      port: 465,
      secure: true,
      auth: { user: "notifier@163.com", pass: "authorization-code" },
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: "Notifier <notifier@163.com>",
      to: "receiver@example.com",
      subject: "Notifier",
      text: "hello",
      html: "<p>hello</p>",
    });
  });
});
