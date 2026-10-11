import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { createApp } from "../src/app.js";
import { FeishuClient } from "../src/feishu/client.js";
import type { Channels } from "../src/channels/types.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

function feishuChannels(): Channels {
  return { feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true } };
}

function bothChannels(): Channels {
  return {
    feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
    wechat: { id: "wechat", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
  };
}

function allChannelsWithAibot(): Channels {
  return {
    ...bothChannels(),
    wecomAibot: { id: "wecom-aibot", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
  };
}

function allChannelsWithEmail(): Channels {
  return {
    ...bothChannels(),
    email: { id: "email", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
  };
}

describe("GET /healthz", () => {
  it("reports only HTTP readiness without sending or checking channel availability", async () => {
    const channels = feishuChannels();
    channels.feishu!.isAvailable = vi.fn(() => false);
    const res = await request(createApp(channels)).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(channels.feishu!.send).not.toHaveBeenCalled();
    expect(channels.feishu!.isAvailable).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/messages — single feishu (backward compat)", () => {
  let agent: MockAgent;
  let client: FeishuClient;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    app = createApp({ feishu: { id: "feishu", send: (b) => client.send(b), isAvailable: () => true } });
  });

  afterEach(() => {
    agent.close();
  });

  it("sends text and returns 200 with results", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, results: { feishu: "ok" } });
  });

  it("returns 400 with field error for invalid body", async () => {
    const res = await request(app).post("/api/v1/messages").send({ type: "text" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation_error");
    expect(res.body.detail).toContain("text");
  });

  it("returns 400 for malformed json", async () => {
    const res = await request(app)
      .post("/api/v1/messages")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_json");
  });

  it("returns 502 with feishu detail on feishu failure", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 19001, StatusMessage: "key not exist" });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("feishu_error");
    expect(res.body.results).toEqual({ feishu: "failed: 19001: key not exist" });
  });
});

describe("POST /api/v1/messages — channel routing", () => {
  it("channel=all sends to every configured channel", async () => {
    const channels = bothChannels();
    const app = createApp(channels);
    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hi"});
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).toHaveBeenCalledTimes(1);
    expect(channels.wechat!.send).toHaveBeenCalledTimes(1);
    expect(res.body.results).toEqual({ feishu: "ok", wechat: "ok" });
  });

  it("channel=wechat sends only to wechat", async () => {
    const channels = bothChannels();
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "wechat" });
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).not.toHaveBeenCalled();
    expect(channels.wechat!.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "text" }),
    );
  });

  it("channel=wecom-aibot sends only to the WeCom AI Bot", async () => {
    const channels = allChannelsWithAibot();
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "markdown", markdown: "**hi**", channel: "wecom-aibot" });
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).not.toHaveBeenCalled();
    expect(channels.wechat!.send).not.toHaveBeenCalled();
    expect(channels.wecomAibot!.send).toHaveBeenCalledWith(expect.objectContaining({ type: "markdown" }));
  });

  it("channel=email sends only to email", async () => {
    const channels = allChannelsWithEmail();
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "email" });
    expect(res.status).toBe(200);
    expect(channels.feishu!.send).not.toHaveBeenCalled();
    expect(channels.wechat!.send).not.toHaveBeenCalled();
    expect(channels.email!.send).toHaveBeenCalledWith(expect.objectContaining({ type: "text" }));
  });

  it("channel=wechat when not configured returns 400", async () => {
    const app = createApp(feishuChannels());
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi", channel: "wechat" });
    expect(res.status).toBe(400);
    expect(res.body.detail).toContain("not configured");
  });

  it("partial failure aggregates results and returns 502", async () => {
    const channels = bothChannels();
    (channels.wechat!.send as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("wechat_not_logged_in"),
    );
    const writeSpy = vi.spyOn(process.stdout, "write");
    try {
      const app = createApp(channels);
      const res = await request(app)
        .post("/api/v1/messages")
        .send({ type: "text", text: "hi"});
      expect(res.status).toBe(502);
      expect(res.body.error).toBe("wechat_error");
      expect(res.body.results).toEqual({ feishu: "ok", wechat: "failed: wechat_not_logged_in" });
      expect(channels.feishu!.send).toHaveBeenCalledTimes(1);
      const anyWrittenChunkContaining = (needle: string) =>
        writeSpy.mock.calls.some(
          ([chunk]) => typeof chunk === "string" && chunk.includes(needle),
        );
      expect(anyWrittenChunkContaining("channel send failed")).toBeTruthy();
      expect(
        writeSpy.mock.calls.some(
          ([chunk]) =>
            typeof chunk === "string" &&
            chunk.includes("channel send failed") &&
            chunk.includes('"channel":"wechat"'),
        ),
      ).toBeTruthy();
    } finally {
      writeSpy.mockRestore();
    }
  });

  it("unavailable wechat channel fails fast without calling send", async () => {
    const channels: Channels = {
      feishu: { id: "feishu", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => true },
      wechat: { id: "wechat", send: vi.fn().mockResolvedValue(undefined), isAvailable: () => false },
    };
    const app = createApp(channels);
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "hi"});
    expect(res.status).toBe(502);
    expect(res.body.results.wechat).toBe("failed: wechat_not_logged_in");
    expect(channels.wechat!.send).not.toHaveBeenCalled();
  });
});
