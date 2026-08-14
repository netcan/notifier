import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { FeishuClient } from "./feishu/client.js";

const config = loadConfig(process.env);

const client = new FeishuClient({
  webhookUrl: config.webhookUrl,
  secret: config.secret,
});

const app = createApp(client);

app.listen(config.port, () => {
  console.log(`notifier listening on :${config.port}`);
});
