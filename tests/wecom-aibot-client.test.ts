import { describe, expect, it, vi } from "vitest";
import {
  type AibotSdkClient,
  WecomAibotClient,
  WecomAibotTargetNotConfiguredError,
  WecomAibotUnavailableError,
} from "../src/wecom-aibot/client.js";

class FakeAibotClient implements AibotSdkClient {
  private readonly handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  connected = false;
  sendMessage = vi.fn().mockResolvedValue(undefined);

  get isConnected(): boolean {
    return this.connected;
  }

  connect(): void {
    this.connected = true;
  }

  disconnect(): void {
    this.connected = false;
  }

  on(event: string, listener: (...args: unknown[]) => void): unknown {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), listener]);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.handlers.get(event) ?? []) listener(...args);
  }
}

describe("WecomAibotClient", () => {
  it("waits for authentication before sending and routes Markdown to the configured chat", async () => {
    const sdk = new FakeAibotClient();
    const client = new WecomAibotClient(
      { botId: "bot-id", secret: "secret", chatId: "chat-id" },
      () => sdk,
    );

    await expect(client.send({ msgtype: "markdown", markdown: { content: "before auth" } })).rejects.toBeInstanceOf(
      WecomAibotUnavailableError,
    );

    client.start();
    expect(sdk.connected).toBe(true);
    sdk.emit("authenticated");
    expect(client.isAvailable()).toBe(true);

    await client.send({ msgtype: "markdown", markdown: { content: "ready" } });
    expect(sdk.sendMessage).toHaveBeenCalledWith("chat-id", {
      msgtype: "markdown",
      markdown: { content: "ready" },
    });
  });

  it("marks the channel unavailable after a disconnect", () => {
    const sdk = new FakeAibotClient();
    const client = new WecomAibotClient(
      { botId: "bot-id", secret: "secret", chatId: "chat-id" },
      () => sdk,
    );
    client.start();
    sdk.emit("authenticated");
    sdk.emit("disconnected", "network failure");
    expect(client.isAvailable()).toBe(false);
  });

  it("discovers but does not automatically select a target", async () => {
    const sdk = new FakeAibotClient();
    const client = new WecomAibotClient({ botId: "bot-id", secret: "secret" }, () => sdk);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      client.start();
      sdk.emit("authenticated");
      sdk.emit("message", { body: { chattype: "single", from: { userid: "alice" } } });

      await expect(client.send({ msgtype: "markdown", markdown: { content: "hello" } })).rejects.toBeInstanceOf(
        WecomAibotTargetNotConfiguredError,
      );
      expect(logSpy).toHaveBeenCalledWith("wecom aibot target discovered: set WECOM_AIBOT_CHAT_ID=alice");
      expect(sdk.sendMessage).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });
});
