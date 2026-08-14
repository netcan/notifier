import { z } from "zod";

const envSchema = z.object({
  FEISHU_WEBHOOK_URL: z.string().url(),
  FEISHU_WEBHOOK_SECRET: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
});

export interface Config {
  webhookUrl: string;
  secret?: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`invalid environment: ${parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")}`);
  }
  return {
    webhookUrl: parsed.data.FEISHU_WEBHOOK_URL,
    secret: parsed.data.FEISHU_WEBHOOK_SECRET || undefined,
    port: parsed.data.PORT,
  };
}
