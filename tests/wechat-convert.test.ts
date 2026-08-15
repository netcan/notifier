import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "wechat-convert-"));

let convert: typeof import("../src/wechat/convert.js");

beforeAll(async () => {
  process.env.WECHAT_STATE_DIR = stateDir;
  convert = await import("../src/wechat/convert.js");
});

afterAll(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("toWechatText", () => {
  it("passes text through", () => {
    expect(convert.toWechatText({ type: "text", text: "hello" })).toBe("hello");
  });

  it("filters markdown to plain text", () => {
    expect(convert.toWechatText({ type: "markdown", markdown: "###### deep **保留** ![img](http://x/y.png)" })).toBe("deep **保留** ");
  });

  it("renders post as markdown then filters", () => {
    const content = {
      zh_cn: {
        title: "部署完成",
        content: [
          { tag: "text", text: "服务已重启" },
          { tag: "a", text: "查看日志", href: "https://logs.example.com" },
          { tag: "at", user_id: "ou_123" },
          { tag: "img", image_key: "img_v2_x" },
        ],
      },
    };
    expect(convert.toWechatText({ type: "post", content })).toBe(
      "# 部署完成\n服务已重启\n[查看日志](https://logs.example.com)\n@ou_123",
    );
  });

  it("renders card as markdown then filters", () => {
    const card = {
      header: { title: { tag: "plain_text", content: "构建失败" } },
      elements: [
        { tag: "div", text: { tag: "lark_md", content: "**编译错误**" } },
        { tag: "hr" },
        { tag: "note", elements: [{ tag: "plain_text", content: "详见日志" }] },
        { tag: "img", img_key: "img_v2_x" },
      ],
    };
    expect(convert.toWechatText({ type: "card", card })).toBe("# 构建失败\n**编译错误**\n---\n详见日志");
  });

  it("throws WechatUnsupportedError for image", () => {
    expect(() => convert.toWechatText({ type: "image", imageKey: "img_v2_x" })).toThrow(
      convert.WechatUnsupportedError,
    );
  });
});
