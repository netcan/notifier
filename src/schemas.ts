import { z } from "zod";

const textSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1),
});

const markdownSchema = z.object({
  type: z.literal("markdown"),
  markdown: z.string().min(1),
});

const postSchema = z.object({
  type: z.literal("post"),
  content: z.record(z.unknown()),
});

const imageSchema = z.object({
  type: z.literal("image"),
  imageKey: z.string().min(1),
});

const cardSchema = z.object({
  type: z.literal("card"),
  card: z.record(z.unknown()),
});

export const sendMessageSchema = z
  .object({
    channel: z.enum(["all", "feishu", "wechat"]).default("all"),
    to: z.string().min(1).optional(),
  })
  .and(
    z.discriminatedUnion("type", [
      textSchema,
      markdownSchema,
      postSchema,
      imageSchema,
      cardSchema,
    ]),
  );

export type SendMessageBody = z.infer<typeof sendMessageSchema>;

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}
