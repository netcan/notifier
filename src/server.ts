import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { FeishuClient } from "./feishu/client.js";

const config = loadConfig(process.env);

if (!config.feishu) {
  throw new Error("feishu channel is required to start the server");
}

const client = new FeishuClient({
  webhookUrl: config.feishu.webhookUrl,
  secret: config.feishu.secret,
});

const app = createApp(client);

app.listen(config.port, () => {
  console.log(`notifier listening on :${config.port}`);
});
