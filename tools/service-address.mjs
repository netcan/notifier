// Emit only the validated listener address. Never print channel configuration.
import "dotenv/config";
import { loadConfig } from "../dist/config.js";

const { host, port } = loadConfig(process.env);
const checkHost = host === "0.0.0.0" ? "127.0.0.1" : !host || host === "::" ? "::1" : host;
const authority = checkHost.includes(":") ? `[${checkHost}]` : checkHost;
console.log(JSON.stringify({ host, port, healthUrl: `http://${authority}:${port}/healthz` }));
