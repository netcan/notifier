import { isIP } from "node:net";
import type { Server } from "node:http";
import type { Express } from "express";
import type { Config } from "./config.js";

/** Bind exactly once; callers receive bind errors without any address fallback. */
export function listenApp(app: Express, config: Pick<Config, "host" | "port">): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen({
      port: config.port,
      host: config.host,
      ipv6Only: config.host !== undefined && isIP(config.host) === 6,
    });
    server.once("error", reject);
    server.once("listening", () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
