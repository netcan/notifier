import "dotenv/config";
import { createApp } from "./app.js";
import { buildChannels } from "./channels/registry.js";
import { loadConfig } from "./config.js";
import { listenApp } from "./listener.js";

const config = loadConfig(process.env);

const { channels, wechatLogin, wecomAibot } = buildChannels(config);
const app = createApp(channels);

try {
  const server = await listenApp(app, config);
  console.log(JSON.stringify({ event: "notifier_listening", address: server.address() }));
} catch (error) {
  const code = error instanceof Error && "code" in error ? error.code : "unknown";
  console.error(JSON.stringify({ event: "notifier_bind_failed", code }));
  process.exit(1);
}

if (wechatLogin) {
  void wechatLogin.ensureLoggedIn();
}
wecomAibot?.start();
