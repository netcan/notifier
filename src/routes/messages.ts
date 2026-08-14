import { Router } from "express";
import type { FeishuClient } from "../feishu/client.js";
import { FeishuError } from "../feishu/client.js";
import { toFeishuPayload } from "../feishu/convert.js";
import { formatZodError, sendMessageSchema } from "../schemas.js";

export function createMessagesRouter(client: FeishuClient): Router {
  const router = Router();

  router.post("/api/v1/messages", async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "validation_error", detail: formatZodError(parsed.error) });
      return;
    }

    const payload = toFeishuPayload(parsed.data);

    try {
      await client.send(payload);
      res.json({ success: true });
    } catch (error) {
      req.log.error({ err: error }, "feishu send failed");
      if (error instanceof FeishuError) {
        res.status(502).json({ error: "feishu_error", detail: `${error.statusCode}: ${error.statusMessage}` });
        return;
      }
      res.status(502).json({ error: "feishu_error", detail: error instanceof Error ? error.message : "unknown error" });
    }
  });

  return router;
}
