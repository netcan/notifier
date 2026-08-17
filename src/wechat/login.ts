import {
  clearStaleAccountsForUserId,
  listIndexedWeixinAccountIds,
  loadWeixinAccount,
  registerWeixinAccountId,
  saveWeixinAccount,
} from "./vendor/auth/accounts.js";
import {
  DEFAULT_ILINK_BOT_TYPE,
  displayQRCode,
  startWeixinLoginWithQr,
  waitForWeixinLogin,
} from "./vendor/auth/login-qr.js";
import { normalizeAccountId } from "./vendor/shims.js";

export type LoginStatus = "idle" | "logging_in" | "logged_in" | "not_logged_in";

export interface WechatLoginManagerOptions {
  autoLogin: boolean;
  timeoutMs?: number;
  displayQr?: (url: string) => void | Promise<void>;
}

export class WechatLoginManager {
  private readonly autoLogin: boolean;
  private readonly timeoutMs: number;
  private readonly displayQr: (url: string) => void | Promise<void>;
  private status: LoginStatus = "idle";
  private loginInProgress = false;

  constructor(options: WechatLoginManagerOptions) {
    this.autoLogin = options.autoLogin;
    this.timeoutMs = options.timeoutMs ?? 600_000;
    this.displayQr = options.displayQr ?? displayQRCode;
  }

  getStatus(): LoginStatus {
    return this.status;
  }

  hasToken(): boolean {
    const ids = listIndexedWeixinAccountIds();
    return ids.some((id) => Boolean(loadWeixinAccount(id)?.token?.trim()));
  }

  async ensureLoggedIn(): Promise<boolean> {
    if (this.loginInProgress) {
      return this.status === "logged_in";
    }
    if (this.hasToken()) {
      this.status = "logged_in";
      return true;
    }
    this.status = "not_logged_in";
    if (!this.autoLogin) return false;
    return this.runLogin();
  }

  triggerRelogin(): void {
    void this.runLogin(true);
  }

  private async runLogin(forceNewCredentials = false): Promise<boolean> {
    if (this.loginInProgress) return false;
    this.loginInProgress = true;
    this.status = "logging_in";
    try {
      try {
        const start = await startWeixinLoginWithQr({
          botType: DEFAULT_ILINK_BOT_TYPE,
          force: forceNewCredentials,
          includeLocalTokens: !forceNewCredentials,
        });
        if (!start.qrcodeUrl) {
          this.status = "not_logged_in";
          return false;
        }
        await this.displayQr(start.qrcodeUrl);
        const wait = await waitForWeixinLogin({
          sessionKey: start.sessionKey,
          timeoutMs: this.timeoutMs,
          verbose: false,
          botType: DEFAULT_ILINK_BOT_TYPE,
          displayQr: this.displayQr,
        });
        if (wait.connected && wait.botToken && wait.accountId) {
          const id = normalizeAccountId(wait.accountId);
          saveWeixinAccount(id, {
            token: wait.botToken,
            baseUrl: wait.baseUrl,
            userId: wait.userId,
          });
          registerWeixinAccountId(id);
          if (wait.userId) {
            clearStaleAccountsForUserId(id, wait.userId, undefined);
          }
          this.status = "logged_in";
          return true;
        }
        this.status = "not_logged_in";
        return false;
      } catch (err) {
        console.error("wechat login failed:", err);
        this.status = "not_logged_in";
        return false;
      }
    } finally {
      this.loginInProgress = false;
    }
  }
}
