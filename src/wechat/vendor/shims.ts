/**
 * 本地 shim，替换 vendored 上游代码对 openclaw/plugin-sdk 的 import。
 * 上游：@tencent-weixin/openclaw-weixin@2.4.6 (MIT)，见 ./README.md
 */
import fs from "node:fs";
import path from "node:path";

function wechatStateDir(): string {
  return process.env.WECHAT_STATE_DIR?.trim() || path.join(process.cwd(), "data", "wechat");
}

/**
 * 上游 openclaw/plugin-sdk 的 account-id 归一化：把原始 ilink_bot_id
 * （形如 "hex@im.bot"）转成文件系统安全 key（形如 "hex-im.bot"）。
 */
export function normalizeAccountId(raw: string): string {
  const id = raw.trim();
  if (!id) throw new Error("accountId is required");
  return id.replace(/@/g, "-");
}

/** 上游用 openclaw tmp dir 写日志；这里指向我们的 state dir/logs。 */
export function resolvePreferredOpenClawTmpDir(): string {
  return path.join(wechatStateDir(), "logs");
}

/**
 * 上游文件锁（proper-lockfile 语义）。单进程 notifier 无并发写者，
 * 直接执行即可；仍保留目录创建以保证路径可用。
 */
export async function withFileLock<T>(
  filePath: string,
  _opts: unknown,
  fn: () => Promise<T>,
): Promise<T> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  return fn();
}
