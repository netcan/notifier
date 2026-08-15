import { Router } from "express";
import type { Channel, Channels } from "../channels/types.js";
import { formatZodError, sendMessageSchema } from "../schemas.js";

function resolveTargets(channels: Channels, channel: "all" | "feishu" | "wechat"): Channel[] {
  if (channel === "all") return Object.values(channels);
  const target = channels[channel];
  return target ? [target] : [];
}

export function createMessagesRouter(channels: Channels): Router {
  const router = Router();

  router.post("/api/v1/messages", async (req, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "validation_error", detail: formatZodError(parsed.error) });
      return;
    }
    const body = parsed.data;
    const targets = resolveTargets(channels, body.channel);
    if (targets.length === 0) {
      res.status(400).json({ error: "validation_error", detail: `channel not configured: ${body.channel}` });
      return;
    }
    if (targets.some((c) => c.id === "wechat") && !body.to) {
      res.status(400).json({ error: "validation_error", detail: "to: required when channel includes wechat" });
      return;
    }

    const results: Record<string, string> = {};
    let firstError: { id: string; message: string } | undefined;

    for (const target of targets) {
      try {
        if (!target.isAvailable()) {
          throw new Error("wechat_not_logged_in");
        }
        await target.send(body, { to: body.to });
        results[target.id] = "ok";
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        req.log.error({ err: error, channel: target.id }, "channel send failed");
        results[target.id] = `failed: ${message}`;
        firstError ??= { id: target.id, message };
      }
    }

    if (firstError) {
      res.status(502).json({
        success: false,
        error: `${firstError.id}_error`,
        detail: firstError.message,
        results,
      });
      return;
    }
    res.json({ success: true, results });
  });

  return router;
}
