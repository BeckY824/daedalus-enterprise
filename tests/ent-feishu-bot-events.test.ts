/**
 * 飞书测试应用入站第一阶段（5.1-s1）：只收、只记、不写业务数据。
 * 密钥都是假值，只在这个文件里，不是任何环境的真值。
 */
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as 事件 } from "@/app/api/feishu/events/route";
import { POST as 卡片 } from "@/app/api/feishu/card/route";
import { 飞书解密 } from "@/lib/enterprise/feishu-bot-inbound";
import { prisma } from "@/lib/prisma";
import { 未登录放行, 未登录精确路径 } from "@/proxy";

const 假钥匙 = "k-test-only";
const 假令牌 = "t-test-only";
const 假号 = "13812345678";
const 上限 = 1024 * 1024;

type 环境键 = "CRM_ENTERPRISE" | "FEISHU_BOT_APP_ID" | "FEISHU_BOT_APP_SECRET" | "FEISHU_BOT_ENCRYPT_KEY" | "FEISHU_BOT_VERIFICATION_TOKEN";
const 原环境 = new Map<string, string | undefined>();

function 设环境(键: 环境键, 值: string) {
  if (!原环境.has(键)) 原环境.set(键, process.env[键]);
  if (值) process.env[键] = 值;
  else delete process.env[键];
}

function 请求(路径: string, body: string, 头: Record<string, string> = {}) {
  return new NextRequest(`http://crm.example.test${路径}`, {
    method: "POST",
    body,
    headers: { "content-type": "application/json", ...头 },
  });
}

function 签名(时间: string, 随机: string, 钥匙: string, body: string) {
  return createHash("sha256").update(时间 + 随机 + 钥匙 + body).digest("hex");
}

function 加密(钥匙: string, 明文: string) {
  const key = createHash("sha256").update(钥匙).digest();
  const iv = randomBytes(16);
  const c = createCipheriv("aes-256-cbc", key, iv);
  return Buffer.concat([iv, c.update(明文, "utf8"), c.final()]).toString("base64");
}

function 加密包(明文: string, 现在 = Math.floor(Date.now() / 1000)) {
  const body = JSON.stringify({ encrypt: 加密(假钥匙, 明文) });
  const 时间 = String(现在);
  const 随机 = "n-test";
  return {
    body,
    头: {
      "x-lark-request-timestamp": 时间,
      "x-lark-request-nonce": 随机,
      "x-lark-signature": 签名(时间, 随机, 假钥匙, body),
    },
  };
}

function 消息(eventId: string, 类型 = "im.message.receive_v1", 内容 = "你好", 额外: Record<string, unknown> = {}) {
  return JSON.stringify({
    schema: "2.0",
    header: { event_id: eventId, event_type: 类型, token: 假令牌 },
    event: { message: { content: 内容 } },
    ...额外,
  });
}

/** 不带 content-length 的分块体。超过上限之后若还被读，记一笔；cancel 也记一笔。 */
function 分块超限(路径: string) {
  const 总 = 上限 + 1;
  const 步 = 64 * 1024;
  let 已送 = 0;
  const 记 = { 取消: false, 超限后还读: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (已送 >= 总) {
        记.超限后还读 = true;
        controller.close();
        return;
      }
      const n = Math.min(步, 总 - 已送);
      controller.enqueue(new Uint8Array(n));
      已送 += n;
    },
    cancel() {
      记.取消 = true;
    },
  });
  const req = new NextRequest(`http://crm.example.test${路径}`, {
    method: "POST",
    body: stream,
    duplex: "half",
    headers: { "content-type": "application/json" },
  });
  return { req, 记 };
}

beforeEach(async () => {
  设环境("CRM_ENTERPRISE", "1");
  设环境("FEISHU_BOT_APP_ID", "cli_test");
  设环境("FEISHU_BOT_APP_SECRET", "s-test-only");
  设环境("FEISHU_BOT_ENCRYPT_KEY", "");
  设环境("FEISHU_BOT_VERIFICATION_TOKEN", 假令牌);
  await prisma.feishuBotEvent.deleteMany();
});

afterEach(() => {
  for (const [键, 值] of 原环境) {
    if (值 === undefined) delete process.env[键];
    else process.env[键] = 值;
  }
  原环境.clear();
  vi.restoreAllMocks();
});

describe("POST /api/feishu/events", () => {
  it("url_verification 明文回 challenge，不入库", async () => {
    const res = await 事件(请求("/api/feishu/events", JSON.stringify({ challenge: "ch-plain", token: 假令牌, type: "url_verification" })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: "ch-plain" });
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("url_verification 加密包回 challenge", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const { body, 头 } = 加密包(JSON.stringify({ challenge: "ch-enc", token: 假令牌, type: "url_verification" }));
    const res = await 事件(请求("/api/feishu/events", body, 头));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: "ch-enc" });
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("签名错回 401", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const { body, 头 } = 加密包(消息("evt-badsig"));
    const res = await 事件(请求("/api/feishu/events", body, { ...头, "x-lark-signature": "0".repeat(64) }));
    expect(res.status).toBe(401);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("加密包解得开但不是 JSON，和解不开一样回 401（不当填充预言）", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const 非json = await 事件(请求("/api/feishu/events", 加密包("not-json").body, 加密包("not-json").头));
    const 坏密文 = await 事件(请求("/api/feishu/events", JSON.stringify({ encrypt: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" })));
    expect(非json.status).toBe(401);
    expect(坏密文.status).toBe(401);
    expect(await 非json.json()).toEqual(await 坏密文.json());
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("校验令牌错回 401", async () => {
    const res = await 事件(请求("/api/feishu/events", JSON.stringify({ challenge: "x", token: "wrong", type: "url_verification" })));
    expect(res.status).toBe(401);
  });

  it("时间戳偏差超过 5 分钟回 401", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const { body, 头 } = 加密包(消息("evt-old"), Math.floor(Date.now() / 1000) - 301);
    const res = await 事件(请求("/api/feishu/events", body, 头));
    expect(res.status).toBe(401);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("同一个 event_id 只记一次", async () => {
    const body = 消息("evt-dup");
    expect((await 事件(请求("/api/feishu/events", body))).status).toBe(200);
    expect((await 事件(请求("/api/feishu/events", body))).status).toBe(200);
    expect(await prisma.feishuBotEvent.count()).toBe(1);
    expect(await prisma.feishuBotEvent.findUnique({ where: { eventId: "evt-dup" } })).toMatchObject({ eventType: "im.message.receive_v1" });
  });

  it("没配校验时两个接口都 404", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", "");
    设环境("FEISHU_BOT_VERIFICATION_TOKEN", "");
    const body = JSON.stringify({ challenge: "x", token: 假令牌, type: "url_verification" });
    expect((await 事件(请求("/api/feishu/events", body))).status).toBe(404);
    expect((await 卡片(请求("/api/feishu/card", body))).status).toBe(404);
  });

  it("未知事件 200 且不入库", async () => {
    const res = await 事件(请求("/api/feishu/events", 消息("evt-unk", "im.chat.member.bot.added_v1")));
    expect(res.status).toBe(200);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("请求体超过 1MB 回 413，不入库", async () => {
    const body = JSON.stringify({ pad: "a".repeat(上限) });
    expect(Buffer.byteLength(body)).toBeGreaterThan(上限);
    const res = await 事件(请求("/api/feishu/events", body));
    expect(res.status).toBe(413);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("加密地址校验不带签名头、令牌对，回 challenge", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const 明文 = JSON.stringify({ challenge: "ch-enc", token: 假令牌, type: "url_verification" });
    const body = JSON.stringify({ encrypt: 加密(假钥匙, 明文) });
    const res = await 事件(请求("/api/feishu/events", body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: "ch-enc" });
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("加密地址校验不带签名头、令牌错，回 401", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const 明文 = JSON.stringify({ challenge: "ch-enc", token: "wrong", type: "url_verification" });
    const body = JSON.stringify({ encrypt: 加密(假钥匙, 明文) });
    const res = await 事件(请求("/api/feishu/events", body));
    expect(res.status).toBe(401);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("加密普通事件不带签名头回 401 且不入库", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const body = JSON.stringify({ encrypt: 加密(假钥匙, 消息("evt-nosig")) });
    const res = await 事件(请求("/api/feishu/events", body));
    expect(res.status).toBe(401);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("只配钥匙不配令牌时两个接口都 404", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    设环境("FEISHU_BOT_VERIFICATION_TOKEN", "");
    const body = JSON.stringify({ challenge: "x", token: 假令牌, type: "url_verification" });
    expect((await 事件(请求("/api/feishu/events", body))).status).toBe(404);
    expect((await 卡片(请求("/api/feishu/card", body))).status).toBe(404);
  });

  it("明文消息落库不含令牌值和 token 键", async () => {
    const body = 消息("evt-plain-tok", "im.message.receive_v1", "你好", { token: 假令牌, challenge: "ch-drop" });
    const res = await 事件(请求("/api/feishu/events", body));
    expect(res.status).toBe(200);
    const 行 = await prisma.feishuBotEvent.findUnique({ where: { eventId: "evt-plain-tok" } });
    expect(行?.rawBody).not.toContain(假令牌);
    expect(行?.rawBody).not.toContain('"token"');
    expect(行?.rawBody).not.toContain('"challenge"');
    expect(行?.rawBody).not.toContain("ch-drop");
  });

  it("加密消息落库不含令牌值和 token 键", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const { body, 头 } = 加密包(消息("evt-enc-tok"));
    const res = await 事件(请求("/api/feishu/events", body, 头));
    expect(res.status).toBe(200);
    const 行 = await prisma.feishuBotEvent.findUnique({ where: { eventId: "evt-enc-tok" } });
    expect(行?.rawBody).not.toContain(假令牌);
    expect(行?.rawBody).not.toContain('"token"');
  });

  it("不带 content-length 的分块超过 1MB 回 413，并取消后续读取", async () => {
    const { req, 记 } = 分块超限("/api/feishu/events");
    expect(req.headers.get("content-length")).toBeNull();
    const res = await 事件(req);
    expect(res.status).toBe(413);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
    expect(记.取消).toBe(true);
    expect(记.超限后还读).toBe(false);
  });

  it("加密事件签名过了、解密后的令牌不对，回 401 且不入库", async () => {
    设环境("FEISHU_BOT_ENCRYPT_KEY", 假钥匙);
    const 明文 = JSON.stringify({
      schema: "2.0",
      header: { event_id: "evt-bad-tok", event_type: "im.message.receive_v1", token: "wrong-token" },
      event: { message: { content: "你好" } },
    });
    const { body, 头 } = 加密包(明文);
    const res = await 事件(请求("/api/feishu/events", body, 头));
    expect(res.status).toBe(401);
    expect(await prisma.feishuBotEvent.count()).toBe(0);
  });

  it("入库原文超过 64KB 时截断并标记", async () => {
    const res = await 事件(请求("/api/feishu/events", 消息("evt-long", "im.message.receive_v1", "A".repeat(70 * 1024))));
    expect(res.status).toBe(200);
    const 行 = await prisma.feishuBotEvent.findUnique({ where: { eventId: "evt-long" } });
    expect(行?.rawBody?.endsWith("…截断")).toBe(true);
    expect(Buffer.byteLength(行?.rawBody ?? "")).toBeLessThanOrEqual(64 * 1024);
    expect(行?.rawBody).not.toContain(假令牌);
    expect(行?.rawBody).not.toContain('"token"');
  });
});

describe("POST /api/feishu/card", () => {
  it("卡片回调的 url_verification 回 challenge", async () => {
    const res = await 卡片(请求("/api/feishu/card", JSON.stringify({ challenge: "card-ch", token: 假令牌, type: "url_verification" })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: "card-ch" });
  });

  it("卡片动作先记下，回空对象", async () => {
    const body = 消息("card-1", "card.action.trigger", "点了确认");
    const res = await 卡片(请求("/api/feishu/card", body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(await prisma.feishuBotEvent.findUnique({ where: { eventId: "card-1" } })).toMatchObject({ eventType: "card.action.trigger" });
  });
});

describe("解密", () => {
  it("飞书文档的已知密文解出 hello world", () => {
    expect(飞书解密("test key", "P37w+VZImNgPEO1RBhJ6RtKl7n6zymIbEG1pReEzghk=")).toBe("hello world"); // gitleaks:allow（飞书文档公开的解密测试向量）
  });
});

describe("打码和放行", () => {
  it("日志和入库没有手机号明文", async () => {
    const 记 = vi.spyOn(console, "info").mockImplementation(() => {});
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const 日 = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await 事件(请求("/api/feishu/events", 消息("evt-mask", "im.message.receive_v1", `请打 ${假号}`)));
    expect(res.status).toBe(200);
    const 行 = await prisma.feishuBotEvent.findUnique({ where: { eventId: "evt-mask" } });
    expect(行?.rawBody).not.toContain(假号);
    expect(行?.rawBody).toContain("138****5678");
    const 日志 = [记, 错, 警, 日].flatMap((s) => s.mock.calls.flat().map((x) => String(x))).join("\n");
    expect(日志).not.toContain(假号);
  });

  it("放行名单只多这两条", () => {
    expect([...未登录精确路径].sort()).toEqual([
      "/api/feishu/card",
      "/api/feishu/events",
      "/forgot",
      "/login",
      "/m",
      "/privacy",
      "/signup",
      "/terms",
    ]);
    expect(未登录放行("/api/feishu/events")).toBe(true);
    expect(未登录放行("/api/feishu/card")).toBe(true);
    expect(未登录放行("/m/home")).toBe(true);
    expect(未登录放行("/api/coach-rec/fetch/abc")).toBe(true);
    expect(未登录放行("/api/feishu/jsapi-sign")).toBe(false);
    expect(未登录放行("/api/feishu/events/extra")).toBe(false);
    expect(未登录放行("/api/health")).toBe(false);
    expect(未登录放行("/dashboard")).toBe(false);
  });
});
