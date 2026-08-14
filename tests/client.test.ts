import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockAgent, setGlobalDispatcher } from "undici";
import { FeishuClient, FeishuError, sign } from "../src/feishu/client.js";

const WEBHOOK_URL = "https://open.feishu.cn/open-apis/bot/v2/hook/test-token";

describe("sign", () => {
  it("matches feishu spec", () => {
    expect(sign(1710000000, "test-secret")).toBe("uwGIsK7rKyRLgQ8KG3x2l2ScpJoWV11zCbp39UuciqA=");
  });
});

describe("FeishuClient", () => {
  let agent: MockAgent;

  beforeEach(() => {
    agent = new MockAgent();
    agent.disableNetConnect();
    setGlobalDispatcher(agent);
  });

  afterEach(() => {
    agent.close();
  });

  it("sends payload and resolves on success", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 0, StatusMessage: "success" });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    await expect(client.send({ msg_type: "text", content: { text: "hi" } })).resolves.toBeUndefined();
  });

  it("attaches timestamp and sign when secret configured", async () => {
    const pool = agent.get("https://open.feishu.cn");
    let requestBody: Record<string, unknown> = {};
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply((opts) => {
      requestBody = JSON.parse(opts.body as string) as Record<string, unknown>;
      return { statusCode: 200, data: { StatusCode: 0, StatusMessage: "success" } };
    });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL, secret: "test-secret" });
    await client.send({ msg_type: "text", content: { text: "hi" } });

    expect(typeof requestBody.timestamp).toBe("number");
    expect(requestBody.sign).toBe(sign(requestBody.timestamp as number, "test-secret"));
    expect(requestBody.msg_type).toBe("text");
  });

  it("rejects with FeishuError when feishu returns non-zero code", async () => {
    const pool = agent.get("https://open.feishu.cn");
    pool.intercept({
      path: "/open-apis/bot/v2/hook/test-token",
      method: "POST",
    }).reply(200, { StatusCode: 19001, StatusMessage: "key not exist" });

    const client = new FeishuClient({ webhookUrl: WEBHOOK_URL });
    const error = await client.send({}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FeishuError);
    expect(error).toMatchObject({
      name: "FeishuError",
      statusCode: 19001,
      statusMessage: "key not exist",
    });
  });

  it("rejects with Error on network failure", async () => {
    const client = new FeishuClient({ webhookUrl: "https://unreachable.invalid/hook/x", timeoutMs: 100 });
    await expect(client.send({})).rejects.toThrow();
  });
});
