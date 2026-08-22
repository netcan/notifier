import "dotenv/config";
import { createApp } from "./app.js";
import { buildChannels } from "./channels/registry.js";
import { loadConfig } from "./config.js";

const config = loadConfig(process.env);

const { channels, wechatLogin, wecomAibot } = buildChannels(config);

if (wechatLogin) {
  void wechatLogin.ensureLoggedIn();
}
wecomAibot?.start();

const app = createApp(channels);

app.listen(config.port, () => {
  console.log(`notifier listening on :${config.port}`);
});
