import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { createApp } from "../src/app.js";
import { FeishuClient } from "../src/feishu/client.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

describe("POST /api/v1/messages", () => {
  let agent: MockAgent;
  let client: FeishuClient;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
    client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    app = createApp(client);
  });

  afterEach(() => {
    agent.close();
  });

  it("sends text and returns 200", async () => {
    const pool = agent.get("https://open.feishu.cn");
    let capturedBody: Record<string, unknown> = {};
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply((opts) => {
      capturedBody = JSON.parse(opts.body as string) as Record<string, unknown>;
      return {
        statusCode: 200,
        data: '{"StatusCode":0,"StatusMessage":"success"}',
        responseOptions: { headers: { "content-type": "application/json" } },
      };
    });

    const res = await request(app).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(capturedBody).toEqual({ msg_type: "text", content: { text: "hello" } });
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

  it("returns 413 for oversized body", async () => {
    const res = await request(app)
      .post("/api/v1/messages")
      .send({ type: "text", text: "a".repeat(1_100_000) });
    expect(res.status).toBe(413);
    expect(res.body.error).toBe("payload_too_large");
    expect(res.body.detail).toBe("request body too large");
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
    expect(res.body.detail).toBe("19001: key not exist");
  });

  it("returns 502 on network failure", async () => {
    const failingClient = new FeishuClient({
      webhookUrl: "https://unreachable.invalid/hook/x",
      timeoutMs: 50,
    });
    const failingApp = createApp(failingClient);
    const res = await request(failingApp).post("/api/v1/messages").send({ type: "text", text: "hello" });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("feishu_error");
  });
});
