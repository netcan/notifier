import { get, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { listenApp } from "../src/listener.js";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  })));
});

function readHealth(host: string, port: number): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    const req = get({ host, port, path: "/healthz", agent: false, timeout: 1000 }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { body += chunk; });
      response.on("end", () => resolve({ status: response.statusCode, body }));
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("health timeout")));
  });
}

function config(host: string) {
  return { ...loadConfig({ FEISHU_WEBHOOK_URL: "https://example.invalid/hook", HOST: host }), port: 0 };
}

describe("HTTP listener", () => {
  it("serves health over IPv6 only without contacting any channel", async () => {
    const send = vi.fn();
    const isAvailable = vi.fn();
    const server = await listenApp(createApp({ feishu: { id: "feishu", send, isAvailable } }), config("::1"));
    servers.push(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing listener address");
    expect(address.address).toBe("::1");
    expect(await readHealth("::1", address.port)).toEqual({ status: 200, body: '{"status":"ok"}' });
    await expect(readHealth("127.0.0.1", address.port)).rejects.toMatchObject({ code: "ECONNREFUSED" });
    expect(send).not.toHaveBeenCalled();
    expect(isAvailable).not.toHaveBeenCalled();
  });

  it("keeps explicit IPv4 working and rejects an occupied bind", async () => {
    const cfg = config("127.0.0.1");
    const server = await listenApp(createApp({}), cfg);
    servers.push(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("missing listener address");
    expect(await readHealth("127.0.0.1", address.port)).toMatchObject({ status: 200 });
    await expect(listenApp(createApp({}), { ...cfg, port: address.port })).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it("rejects an unavailable IPv6 address instead of choosing another listener", async () => {
    await expect(listenApp(createApp({}), config("2001:db8::e"))).rejects.toMatchObject({ code: "EADDRNOTAVAIL" });
  });
});
