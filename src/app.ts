import express from "express";
import type { FeishuClient } from "./feishu/client.js";
import { createMessagesRouter } from "./routes/messages.js";

export function createApp(client: FeishuClient): express.Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(createMessagesRouter(client));

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid_json", detail: "malformed JSON body" });
      return;
    }
    res.status(500).json({ error: "internal_error", detail: "unexpected error" });
  });

  return app;
}
