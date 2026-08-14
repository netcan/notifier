import { createHmac } from "node:crypto";
import { fetch } from "undici";

export class FeishuError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly statusMessage: string,
  ) {
    super(`feishu error ${statusCode}: ${statusMessage}`);
    this.name = "FeishuError";
  }
}

export function sign(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  return createHmac("sha256", stringToSign).update("").digest("base64");
}

export interface FeishuClientOptions {
  webhookUrl: string;
  secret?: string;
  timeoutMs?: number;
}

interface FeishuResponse {
  StatusCode?: number;
  StatusMessage?: string;
}

export class FeishuClient {
  private readonly webhookUrl: string;
  private readonly secret?: string;
  private readonly timeoutMs: number;

  constructor(options: FeishuClientOptions) {
    this.webhookUrl = options.webhookUrl;
    this.secret = options.secret;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(payload: Record<string, unknown>): Promise<void> {
    const body: Record<string, unknown> = { ...payload };
    if (this.secret) {
      const timestamp = Math.floor(Date.now() / 1000);
      body.timestamp = timestamp;
      body.sign = sign(timestamp, this.secret);
    }

    let response: Awaited<ReturnType<typeof fetch>>;
    try {
      response = await fetch(this.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new Error(`feishu network error: ${(error as Error).message}`, { cause: error });
    }

    if (response.status !== 200) {
      throw new Error(`feishu http error: ${response.status}`, { cause: await response.text() });
    }

    const result = (await response.json()) as FeishuResponse;
    if (result.StatusCode !== 0) {
      throw new FeishuError(result.StatusCode ?? -1, result.StatusMessage ?? "unknown error");
    }
  }
}
