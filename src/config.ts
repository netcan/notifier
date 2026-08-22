import { z } from "zod";

const envSchema = z.object({
  FEISHU_WEBHOOK_URL: z.string().url().optional(),
  FEISHU_WEBHOOK_SECRET: z.string().optional(),
  WECHAT_STATE_DIR: z.string().optional(),
  WECHAT_AUTO_LOGIN: z
    .preprocess((val) => (typeof val === "string" ? val === "true" : val), z.boolean())
    .default(true),
  WECOM_AIBOT_BOT_ID: z.string().min(1).optional(),
  WECOM_AIBOT_SECRET: z.string().min(1).optional(),
  WECOM_AIBOT_CHAT_ID: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3000),
});

export interface Config {
  feishu?: { webhookUrl: string; secret?: string };
  wechat?: { autoLogin: boolean };
  wecomAibot?: { botId: string; secret: string; chatId?: string };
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
  const wechat = parsed.data.WECHAT_STATE_DIR !== undefined
    ? { autoLogin: parsed.data.WECHAT_AUTO_LOGIN }
    : undefined;
  const wecomAibotCredentials = {
    botId: parsed.data.WECOM_AIBOT_BOT_ID,
    secret: parsed.data.WECOM_AIBOT_SECRET,
  };
  const wecomAibotValues = {
    ...wecomAibotCredentials,
    chatId: parsed.data.WECOM_AIBOT_CHAT_ID,
  };
  const hasWecomAibotSetting = Object.values(wecomAibotValues).some((value) => value !== undefined);
  const missingWecomAibotSettings = Object.entries(wecomAibotCredentials)
    .filter(([, value]) => value === undefined)
    .map(([key]) => `WECOM_AIBOT_${key.replace(/([A-Z])/g, "_$1").toUpperCase()}`);
  if (hasWecomAibotSetting && missingWecomAibotSettings.length > 0) {
    throw new Error(`invalid environment: ${missingWecomAibotSettings.join(", ")} required when configuring WeCom AI Bot`);
  }
  const wecomAibot = hasWecomAibotSetting
    ? {
        botId: wecomAibotValues.botId!,
        secret: wecomAibotValues.secret!,
        chatId: wecomAibotValues.chatId,
      }
    : undefined;

  if (!feishu && !wechat && !wecomAibot) {
    throw new Error(
      "invalid environment: at least one channel is required (FEISHU_WEBHOOK_URL, WECHAT_STATE_DIR, or WECOM_AIBOT_*)",
    );
  }
  return { feishu, wechat, wecomAibot, port: parsed.data.PORT };
}
