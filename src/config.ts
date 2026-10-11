import { z } from "zod";
import { isIP } from "node:net";

const hostSchema = z.string().refine((host) => {
  const family = isIP(host);
  if (!family || host.includes("%")) return false;
  return family !== 6 || !new URL(`http://[${host}]`).hostname.startsWith("[::ffff:");
}, "must be an unscoped IPv4/IPv6 address, not an IPv4-mapped address").brand<"ListenHost">();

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
  EMAIL_SMTP_HOST: z.string().min(1).optional(),
  EMAIL_SMTP_PORT: z.coerce.number().int().positive().optional(),
  EMAIL_SMTP_SECURE: z
    .preprocess((val) => (typeof val === "string" ? val === "true" : val), z.boolean())
    .optional(),
  EMAIL_SMTP_USER: z.string().min(1).optional(),
  EMAIL_SMTP_PASSWORD: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(1).optional(),
  EMAIL_TO: z.string().min(1).optional(),
  HOST: hostSchema.optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

export interface Config {
  feishu?: { webhookUrl: string; secret?: string };
  wechat?: { autoLogin: boolean };
  wecomAibot?: { botId: string; secret: string; chatId?: string };
  email?: { host: string; port: number; secure: boolean; user: string; password: string; from: string; to: string };
  port: number;
  host?: z.infer<typeof hostSchema>;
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

  const emailValues = {
    host: parsed.data.EMAIL_SMTP_HOST,
    user: parsed.data.EMAIL_SMTP_USER,
    password: parsed.data.EMAIL_SMTP_PASSWORD,
    to: parsed.data.EMAIL_TO,
  };
  const emailEnvironmentNames = {
    host: "EMAIL_SMTP_HOST",
    user: "EMAIL_SMTP_USER",
    password: "EMAIL_SMTP_PASSWORD",
    to: "EMAIL_TO",
  };
  const hasEmailSetting = Object.values({ ...emailValues, from: parsed.data.EMAIL_FROM })
    .some((value) => value !== undefined);
  const missingEmailSettings = Object.entries(emailValues)
    .filter(([, value]) => value === undefined)
    .map(([key]) => emailEnvironmentNames[key as keyof typeof emailEnvironmentNames]);
  if (hasEmailSetting && missingEmailSettings.length > 0) {
    throw new Error(`invalid environment: ${missingEmailSettings.join(", ")} required when configuring email`);
  }
  const email = hasEmailSetting
    ? {
        host: emailValues.host!,
        port: parsed.data.EMAIL_SMTP_PORT ?? 465,
        secure: parsed.data.EMAIL_SMTP_SECURE ?? true,
        user: emailValues.user!,
        password: emailValues.password!,
        from: parsed.data.EMAIL_FROM ?? emailValues.user!,
        to: emailValues.to!,
      }
    : undefined;

  if (!feishu && !wechat && !wecomAibot && !email) {
    throw new Error(
      "invalid environment: at least one channel is required (FEISHU_WEBHOOK_URL, WECHAT_STATE_DIR, WECOM_AIBOT_*, or EMAIL_SMTP_*)",
    );
  }
  return { feishu, wechat, wecomAibot, email, host: parsed.data.HOST, port: parsed.data.PORT };
}
