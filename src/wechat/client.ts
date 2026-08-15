import {
  DEFAULT_BASE_URL,
  listIndexedWeixinAccountIds,
  loadWeixinAccount,
} from "./vendor/auth/accounts.js";
import { sendMessageWeixin } from "./vendor/messaging/send.js";

export type WechatErrorKind = "not_logged_in" | "stale_token" | "send_failed";

export class WechatError extends Error {
  constructor(
    public readonly kind: WechatErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "WechatError";
  }
}

function isStaleTokenError(err: unknown): boolean {
  return err instanceof Error && /ret=-14/.test(err.message);
}

export interface WechatClientOptions {
  timeoutMs?: number;
  onStaleToken: () => void;
}

export class WechatClient {
  private readonly timeoutMs: number;
  private readonly onStaleToken: () => void;

  constructor(options: WechatClientOptions) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.onStaleToken = options.onStaleToken;
  }

  hasToken(): boolean {
    const ids = listIndexedWeixinAccountIds();
    return ids.some((id) => Boolean(loadWeixinAccount(id)?.token?.trim()));
  }

  async send(text: string, to?: string): Promise<void> {
    const ids = listIndexedWeixinAccountIds();
    const id = ids[ids.length - 1];
    if (!id) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no account registered");
    }
    const account = loadWeixinAccount(id);
    if (!account?.token?.trim()) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no token for account");
    }
    const recipient = to?.trim() || account.userId?.trim();
    if (!recipient) {
      throw new WechatError("send_failed", "wechat_missing_recipient: to required when account has no userId");
    }
    try {
      await sendMessageWeixin({
        to: recipient,
        text,
        opts: {
          baseUrl: account.baseUrl?.trim() || DEFAULT_BASE_URL,
          token: account.token,
          timeoutMs: this.timeoutMs,
        },
      });
    } catch (err) {
      if (isStaleTokenError(err)) {
        this.onStaleToken();
        throw new WechatError("stale_token", `wechat_token_expired: ${(err as Error).message}`);
      }
      throw new WechatError("send_failed", err instanceof Error ? err.message : String(err));
    }
  }
}
