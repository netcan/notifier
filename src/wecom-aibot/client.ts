import { WSClient, type WSClientOptions } from "@wecom/aibot-node-sdk";

export interface WecomAibotClientOptions {
  botId: string;
  secret: string;
  chatId?: string;
}

export interface AibotSdkClient {
  connect(): void;
  disconnect(): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  sendMessage(chatId: string, body: Record<string, unknown>): Promise<unknown>;
  readonly isConnected: boolean;
}

export type AibotClientFactory = (options: WSClientOptions) => AibotSdkClient;

export class WecomAibotUnavailableError extends Error {
  constructor() {
    super("wecom_aibot_not_available");
    this.name = "WecomAibotUnavailableError";
  }
}

export class WecomAibotTargetNotConfiguredError extends Error {
  constructor() {
    super("wecom_aibot_chat_id_not_configured");
    this.name = "WecomAibotTargetNotConfiguredError";
  }
}

const createSdkClient: AibotClientFactory = (options) => new WSClient(options) as unknown as AibotSdkClient;

export class WecomAibotClient {
  private readonly chatId?: string;
  private readonly client: AibotSdkClient;
  private authenticated = false;
  private started = false;

  constructor(options: WecomAibotClientOptions, clientFactory: AibotClientFactory = createSdkClient) {
    this.chatId = options.chatId;
    this.client = clientFactory({
      botId: options.botId,
      secret: options.secret,
      maxReconnectAttempts: -1,
      logger: {
        debug: () => {},
        info: (message) => console.log(`wecom aibot: ${message}`),
        warn: (message) => console.warn(`wecom aibot: ${message}`),
        error: (message) => console.error(`wecom aibot: ${message}`),
      },
    });
    this.client.on("authenticated", () => {
      this.authenticated = true;
      console.log("wecom aibot authenticated");
    });
    this.client.on("disconnected", () => {
      this.authenticated = false;
    });
    this.client.on("error", (error) => {
      this.authenticated = false;
      console.error("wecom aibot connection error:", error);
    });
    this.client.on("message", (frame) => this.logTarget(frame));
    this.client.on("event", (frame) => this.logTarget(frame));
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.client.connect();
  }

  stop(): void {
    this.started = false;
    this.authenticated = false;
    this.client.disconnect();
  }

  isAvailable(): boolean {
    return this.authenticated && this.client.isConnected;
  }

  async send(payload: Record<string, unknown>): Promise<void> {
    if (!this.isAvailable()) throw new WecomAibotUnavailableError();
    if (!this.chatId) throw new WecomAibotTargetNotConfiguredError();
    await this.client.sendMessage(this.chatId, payload);
  }

  private logTarget(frame: unknown): void {
    if (!frame || typeof frame !== "object") return;
    const body = (frame as { body?: unknown }).body;
    if (!body || typeof body !== "object") return;
    const message = body as {
      chattype?: unknown;
      chatid?: unknown;
      from?: { userid?: unknown };
    };
    const target =
      message.chattype === "group" && typeof message.chatid === "string"
        ? message.chatid
        : typeof message.from?.userid === "string"
          ? message.from.userid
          : undefined;
    if (target) console.log(`wecom aibot target discovered: set WECOM_AIBOT_CHAT_ID=${target}`);
  }
}
