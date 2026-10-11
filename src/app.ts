import express from "express";
import { pinoHttp } from "pino-http";
import type { Channels } from "./channels/types.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(channels: Channels): express.Express {
  const app = express();
  app.use(pinoHttp({ autoLogging: true }));
  app.get("/healthz", (_req, res) => { res.json({ status: "ok" }); });
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(channels));

  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const logger = req.log ?? console;
    logger.error(err);
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid_json", detail: "malformed JSON body" });
      return;
    }
    if (err instanceof Error && "type" in err && err.type === "entity.too.large") {
      res.status(413).json({ error: "payload_too_large", detail: "request body too large" });
      return;
    }
    res.status(500).json({ error: "internal_error", detail: "unexpected error" });
  });

  return app;
}
