import { z } from "zod";

const envSchema = z.object({
  FEISHU_WEBHOOK_URL: z.string().url().optional(),
  FEISHU_WEBHOOK_SECRET: z.string().optional(),
  WECHAT_STATE_DIR: z.string().optional(),
  WECHAT_AUTO_LOGIN: z
    .preprocess((val) => (typeof val === "string" ? val === "true" : val), z.boolean())
    .default(true),
  PORT: z.coerce.number().int().positive().default(3000),
});

export interface Config {
  feishu?: { webhookUrl: string; secret?: string };
  wechat?: { autoLogin: boolean };
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `invalid environment: ${parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")}`,
    );
  }
  const feishu = parsed.data.FEISHU_WEBHOOK_URL
    ? { webhookUrl: parsed.data.FEISHU_WEBHOOK_URL, secret: parsed.data.FEISHU_WEBHOOK_SECRET || undefined }
    : undefined;
  const wechat = parsed.data.WECHAT_STATE_DIR !== undefined || env.WECHAT_AUTO_LOGIN !== undefined
    ? { autoLogin: parsed.data.WECHAT_AUTO_LOGIN }
    : undefined;
  if (!feishu && !wechat) {
    throw new Error(
      "invalid environment: at least one channel is required (FEISHU_WEBHOOK_URL or WECHAT_STATE_DIR)",
    );
  }
  return { feishu, wechat, port: parsed.data.PORT };
}
