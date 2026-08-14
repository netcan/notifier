import express from "express";
import { pinoHttp } from "pino-http";
import type { FeishuClient } from "./feishu/client.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(client: FeishuClient): express.Express {
  const app = express();
  app.use(pinoHttp({ autoLogging: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(client));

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
