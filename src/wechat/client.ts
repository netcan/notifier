import {
  DEFAULT_BASE_URL,
  listIndexedWeixinAccountIds,
  loadWeixinAccount,
} from "./vendor/auth/accounts.js";
import { sendMessageWeixin } from "./vendor/messaging/send.js";

export type WechatErrorKind = "not_logged_in" | "context_expired" | "stale_token" | "send_failed";

export class WechatError extends Error {
  constructor(
    public readonly kind: WechatErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "WechatError";
  }
}

function isStaleSessionError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /ret=-14\b/.test(err.message);
}

function isContextExpiredError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /ret=-2\b/.test(err.message) && /errmsg=(?:prepare failed\b|\(none\)\s*$|\s*$)/i.test(err.message);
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

  async send(text: string): Promise<void> {
    const ids = listIndexedWeixinAccountIds();
    const id = ids[ids.length - 1];
    if (!id) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no account registered");
    }
    const account = loadWeixinAccount(id);
    if (!account?.token?.trim()) {
      throw new WechatError("not_logged_in", "wechat_not_logged_in: no token for account");
    }
    const recipient = account.userId?.trim();
    if (!recipient) {
      throw new WechatError("send_failed", "wechat_missing_recipient: account has no userId, re-login to bind the scanner");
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
      if (isStaleSessionError(err)) {
        this.onStaleToken();
        throw new WechatError("stale_token", `wechat_session_expired: ${(err as Error).message}`);
      }
      if (isContextExpiredError(err)) {
        throw new WechatError("context_expired", `wechat_context_expired: ${(err as Error).message}`);
      }
      throw new WechatError("send_failed", err instanceof Error ? err.message : String(err));
    }
  }
}
