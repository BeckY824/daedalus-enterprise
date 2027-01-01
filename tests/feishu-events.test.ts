/**
 * 5.3 / 5.1 飞书事件订阅接口骨架 /api/feishu/events 本地假事件测试。
 * 覆盖：
 *   - 非企业版 404；未配置 encryptKey / verificationToken 回 503（仅配了 appId/appSecret 也回 503）
 *   - url_verification challenge（明文签名 + 加密载荷）原样返回，不写库
 *   - 正常消息（文本、图片/语音附件引用，明文签名与 AES-256-CBC 加密）落库，status = pending，只落库不处理，token 不落库
 *   - 重复消息（同一 event_id 顺序重试与并发到达）只落一次，唯一键兜底，回 200 duplicate:true
 *   - 签名错（X-Lark-Signature 错、缺签名头、密文被改、verificationToken 错）一律 401 且不写库
 *   - 支持从 Setting entConn.feishu（含 enc:v1: 密文）或环境变量读取凭据，绝不发任何外部网络请求
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { encryptSecret, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { POST } from "../src/app/api/feishu/events/route";
import { 加密飞书事件, 入站串行队列, 算飞书事件签名 } from "@/packs/feishu/lib/feishu-events";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { resetDb } from "./reset";

const { 直写探针 } = vi.hoisted(() => ({ 直写探针: vi.fn() }));
vi.mock("@/packs/feishu/lib/feishu-direct", async (orig) => {
  const m = await orig<typeof import("@/packs/feishu/lib/feishu-direct")>();
  直写探针.mockImplementation(m.处理入站消息);
  return { ...m, 处理入站消息: 直写探针 };
});

const 测试加密钥 = "feishu-test-encrypt-key-0123456789";
const 测试校验码 = "vt_feishu_test_token_abc";

function 构造请求(rawBody: string, opts?: { encryptKey?: string; ts?: string; nonce?: string; sig?: string }) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  if (opts?.encryptKey) {
    const ts = opts.ts ?? String(Math.floor(Date.now() / 1000));
    const nonce = opts.nonce ?? "nonce_fixed_01";
    const sig = opts.sig ?? 算飞书事件签名(ts, nonce, opts.encryptKey, rawBody);
    headers.set("x-lark-request-timestamp", ts);
    headers.set("x-lark-request-nonce", nonce);
    headers.set("x-lark-signature", sig);
  } else {
    if (opts?.ts) headers.set("x-lark-request-timestamp", opts.ts);
    if (opts?.nonce) headers.set("x-lark-request-nonce", opts.nonce);
    if (opts?.sig) headers.set("x-lark-signature", opts.sig);
  }
  return new NextRequest("https://crm.example.test/api/feishu/events", {
    method: "POST",
    headers,
    body: rawBody,
  });
}

function 假消息事件(p: {
  eventId: string;
  token?: string;
  openId?: string;
  messageId?: string;
  messageType?: string;
  content?: Record<string, unknown>;
}) {
  return {
    schema: "2.0",
    header: {
      event_id: p.eventId,
      event_type: "im.message.receive_v1",
      create_time: "1700000100000",
      token: p.token ?? 测试校验码,
      app_id: "cli_fake_app",
      tenant_key: "tenant_fake",
    },
    event: {
      sender: {
        sender_id: {
          open_id: p.openId ?? "ou_fake_sales_01",
          user_id: "u_fake_01",
        },
        sender_type: "user",
      },
      message: {
        message_id: p.messageId ?? "om_fake_001",
        chat_id: "oc_fake_p2p",
        chat_type: "p2p",
        message_type: p.messageType ?? "text",
        content: JSON.stringify(p.content ?? { text: "客户确认下周一寄样品" }),
      },
    },
  };
}

let 外部请求拦截: ReturnType<typeof vi.fn>;
let 还原能力: Array<() => void> = [];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  vi.stubEnv("ENT_FEISHU_ENCRYPT_KEY", "");
  vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", "");
  // 回调落表不受 feishu-inbound 开关管（开关只管落表后的直写与页面）；本文件验的是「只落库不处理」，
  // 所以授权放行但开关不设（= 关），免得后台直写改状态、发回执。直写本身的用例在 feishu-direct 系列文件里。
  还原能力 = [
    注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound"], 签发时间: "x" } })),
    注入开关读取(() => undefined),
  ];
  外部请求拦截 = vi.fn(async () => {
    throw new Error("禁止访问真实飞书或外部网络");
  });
  vi.stubGlobal("fetch", 外部请求拦截);
});

afterEach(() => {
  for (const f of 还原能力.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  invalidateSettingsCache();
});

afterAll(() => prisma.$disconnect());

describe("/api/feishu/events 门槛与配置读取", () => {
  it("feishu-inbound 开关没设 / 显式 false：回调与 main 一致（不 404），照旧落表，不跑直写", async () => {
    for (const 值 of [undefined, false] as const) {
      await resetDb();
      for (const f of 还原能力.splice(0)) f();
      还原能力.push(
        注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "x" } })),
        注入开关读取(() => 值),
      );
      // 凭据整套只读库里的飞书连接、不回落环境变量（3bc2974b9），所以这里写库而不是 stubEnv
      await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥), verificationToken: encryptSecret(测试校验码) });
      invalidateSettingsCache();
      直写探针.mockClear();
      const 验 = await POST(构造请求(JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_off" }), { encryptKey: 测试加密钥 }));
      expect(验.status).toBe(200);
      const 事件 = 假消息事件({ eventId: `ev_off_${String(值)}`, token: 测试校验码 });
      const res = await POST(构造请求(JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(事件), 测试加密钥) }), { encryptKey: 测试加密钥 }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ code: 0, msg: "ok", duplicate: false });
      await new Promise((r) => setTimeout(r, 50));
      const 行们 = await prisma.inboundCommunicationIngest.findMany();
      expect(行们).toHaveLength(1);
      expect(行们[0].status).toBe("pending");
      expect(直写探针).not.toHaveBeenCalled();
    }
  });

  it("飞书停付费：校验地址照答，收到消息回 200 不落表，点卡片回停用原话（T-1813）", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥), verificationToken: encryptSecret(测试校验码) });
    invalidateSettingsCache();
    vi.stubEnv("CRM_PACKS_PAUSED", "飞书");
    const 发 = async (体: object) => {
      const res = await POST(构造请求(JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(体), 测试加密钥) }), { encryptKey: 测试加密钥 }));
      return [res.status, await res.json()];
    };
    expect((await 发({ type: "url_verification", token: 测试校验码, challenge: "ch_p" }))[1]).toEqual({ challenge: "ch_p" });
    const 消息 = 假消息事件({ eventId: "ev_paused", token: 测试校验码 });
    expect(await 发(消息)).toEqual([200, { code: 0, msg: "ignored" }]);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    expect(await 发({ ...消息, header: { ...消息.header, event_type: "card.action.trigger" } })).toEqual([200, { toast: { type: "error", content: "『飞书』已停用，以前的数据还能看；续费后接着用" } }]);
  });

  it("入站串行队列：同一时刻只跑 1 条，前一条抛错不挡后一条", async () => {
    const 序: string[] = [];
    let 并发 = 0;
    let 最大 = 0;
    const 任务 = (名: string, 抛 = false) => () =>
      (async () => {
        并发++;
        最大 = Math.max(最大, 并发);
        序.push(`开${名}`);
        await new Promise((r) => setTimeout(r, 10));
        序.push(`完${名}`);
        并发--;
        if (抛) throw new Error("x");
        return 名;
      })();
    const [r1, r2, r3] = await Promise.allSettled([入站串行队列(任务("a", true)), 入站串行队列(任务("b")), 入站串行队列(任务("c"))]);
    expect(r1.status).toBe("rejected");
    expect(r2).toMatchObject({ status: "fulfilled", value: "b" });
    expect(r3).toMatchObject({ status: "fulfilled", value: "c" });
    expect(最大).toBe(1);
    expect(序).toEqual(["开a", "完a", "开b", "完b", "开c", "完c"]);
  });

  it("非企业版返回 404，不写库", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "0");
    await setSetting(连接键("feishu"), { verificationToken: encryptSecret(测试校验码) });
    const body = JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_1" });
    const res = await POST(构造请求(body));
    expect(res.status).toBe(404);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("未配置 encryptKey 与 verificationToken（哪怕已配 appId/appSecret）返回 503", async () => {
    await setSetting(连接键("feishu"), { appId: "cli_only", appSecret: encryptSecret("sec_only") });
    const body = JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_503" });
    const res = await POST(构造请求(body));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("未配置");
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    expect(外部请求拦截).not.toHaveBeenCalled();
  });

  it("收到加密事件但只配了 verificationToken、未配 encryptKey 时返回 401（encryptKey 必配）", async () => {
    await setSetting(连接键("feishu"), { verificationToken: encryptSecret(测试校验码) });
    const 密文体 = JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_enc" }), 测试加密钥) });
    const res = await POST(构造请求(密文体));
    expect(res.status).toBe(401);
  });

  it("没配 encryptKey：只放行明文 url_verification，普通事件一律 401 且不落库", async () => {
    await setSetting(连接键("feishu"), { verificationToken: encryptSecret(测试校验码) });
    const ch = await POST(构造请求(JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_ok" })));
    expect(ch.status).toBe(200);
    const 普通 = await POST(构造请求(JSON.stringify(假消息事件({ eventId: "ev_nokey_01" }))));
    expect(普通.status).toBe(401);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("库里没有飞书连接就当没配：环境变量里有整套凭据也回 503，不读 env 兜底", async () => {
    vi.stubEnv("ENT_FEISHU_ENCRYPT_KEY", 测试加密钥);
    vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", 测试校验码);
    const 体 = JSON.stringify({ type: "url_verification", token: 测试校验码, challenge: "ch_env_only" });
    const res = await POST(构造请求(体, { encryptKey: 测试加密钥 }));
    expect(res.status).toBe(503);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("库里有 encryptKey 就不回落环境变量；库里值解不开回 503 并打一行日志（不含请求体）", async () => {
    vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", "env_token_should_not_mix");
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥), verificationToken: encryptSecret(测试校验码) });
    const 体 = JSON.stringify({ type: "url_verification", token: "env_token_should_not_mix", challenge: "ch_mix" });
    expect((await POST(构造请求(体, { encryptKey: 测试加密钥 }))).status).toBe(401);

    await prisma.setting.deleteMany({ where: { key: 连接键("feishu") } });
    invalidateSettingsCache();
    await prisma.setting.create({ data: { key: 连接键("feishu"), value: JSON.stringify({ encryptKey: "enc:v1:broken" }) } });
    invalidateSettingsCache();
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(构造请求("{\"secret_body_marker\":1}"));
    expect(res.status).toBe(503);
    expect(日志).toHaveBeenCalledTimes(1);
    expect(String(日志.mock.calls[0].join(" "))).not.toContain("secret_body_marker");
    日志.mockRestore();
  });

  it("客户端中途断开 / 读请求体出错回 400（不是 500），不落库", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥) });
    const 断开流 = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("{\"a\":"));
        c.error(new Error("aborted"));
      },
    });
    const 断开 = { headers: new Headers(), body: 断开流 } as unknown as NextRequest;
    const res = await POST(断开);
    expect(res.status).toBe(400);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("超 1MB 回 413（声明超限与无 content-length 流式超限），未配凭据 / 非企业版不读 body", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥) });
    const 大 = "x".repeat(1024 * 1024 + 10);
    const 声明 = new NextRequest("https://crm.example.test/api/feishu/events", {
      method: "POST",
      headers: { "content-length": String(大.length) },
      body: "{}",
    });
    expect((await POST(声明)).status).toBe(413);
    const 流 = new ReadableStream<Uint8Array>({
      start(c) {
        const 块 = new TextEncoder().encode("y".repeat(512 * 1024));
        c.enqueue(块);
        c.enqueue(块);
        c.enqueue(块);
        c.close();
      },
    });
    const 无长度 = { headers: new Headers(), body: 流 } as unknown as NextRequest;
    expect((await POST(无长度)).status).toBe(413);

    for (const 场景 of ["非企业版", "未配凭据"]) {
      vi.stubEnv("CRM_ENTERPRISE", 场景 === "非企业版" ? "0" : "1");
      if (场景 === "未配凭据") await prisma.setting.deleteMany({ where: { key: 连接键("feishu") } });
      invalidateSettingsCache();
      const text = vi.fn(async () => "{}");
      const getBody = vi.fn(() => null);
      const 假请求 = { headers: new Headers(), text, get body() { return getBody(); } } as unknown as NextRequest;
      const res = await POST(假请求);
      expect(res.status).toBe(场景 === "非企业版" ? 404 : 503);
      expect(text).not.toHaveBeenCalled();
      expect(getBody).not.toHaveBeenCalled();
    }
  });
});

describe("/api/feishu/events url_verification challenge", () => {
  it("明文签名与 AES 加密两种模式均原样返回 challenge，且不落库", async () => {
    await setSetting(连接键("feishu"), {
      encryptKey: encryptSecret(测试加密钥),
      verificationToken: encryptSecret(测试校验码),
    });

    // 1) 飞书开启 Encrypt Key 时的加密 challenge（无 X-Lark-Signature 头，靠解密 + token 验证）
    const 明文1 = JSON.stringify({ challenge: "challenge_enc_xyz_99", token: 测试校验码, type: "url_verification" });
    const 加密体1 = JSON.stringify({ encrypt: 加密飞书事件(明文1, 测试加密钥) });
    const res1 = await POST(构造请求(加密体1));
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ challenge: "challenge_enc_xyz_99" });

    // 2) 带 X-Lark-Signature 头的明文 challenge
    const 明文2 = JSON.stringify({ challenge: "challenge_plain_42", token: 测试校验码, type: "url_verification" });
    const res2 = await POST(构造请求(明文2, { encryptKey: 测试加密钥 }));
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ challenge: "challenge_plain_42" });

    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    expect(外部请求拦截).not.toHaveBeenCalled();
  });
});

describe("/api/feishu/events 正常消息与重复消息幂等", () => {
  beforeEach(async () => {
    await setSetting(连接键("feishu"), {
      appId: "cli_fake_app",
      appSecret: encryptSecret("sec_fake"),
      encryptKey: encryptSecret(测试加密钥),
      verificationToken: encryptSecret(测试校验码),
    });
  });

  it("加密正常文本消息：验签解密后落库（status=pending、关联客户/项目为空、token 去敏不进库），不触发跟进写入", async () => {
    const 事件 = 假消息事件({
      eventId: "ev_norm_text_01",
      openId: "ou_seller_a",
      messageId: "om_text_01",
      content: { text: "客户说预算批下来了，周五对合同" },
    });
    const rawBody = JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(事件), 测试加密钥) });
    const res = await POST(构造请求(rawBody, { encryptKey: 测试加密钥 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 0, msg: "ok", duplicate: false });

    const 行们 = await prisma.inboundCommunicationIngest.findMany();
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({
      channel: "feishu",
      externalMessageId: "om_text_01",
      senderExternalId: "ou_seller_a",
      attachmentRef: null,
      status: "pending",
      customerId: null,
      projectId: null,
    });
    expect(行们[0].rawContent).toContain("客户说预算批下来了，周五对合同");
    expect(行们[0].rawContent).not.toContain(测试校验码);
    // 只落库不处理：不产生任何 FollowUp
    expect(await prisma.followUp.count()).toBe(0);
    // 只收只记：客户 / 项目 / 附件等业务表一行不动（B1-5 验收 1）
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.attachment.count()).toBe(0);
    expect(外部请求拦截).not.toHaveBeenCalled();
  });

  it("带媒体与合并转发消息：自动提取 attachmentRef 引用", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥), verificationToken: encryptSecret(测试校验码) });
    invalidateSettingsCache();

    const 语音事件 = 假消息事件({
      eventId: "ev_audio_01",
      messageId: "om_audio_01",
      messageType: "audio",
      content: { file_key: "file_v2_audio_key", duration: 8200 },
    });
    const raw1 = JSON.stringify(语音事件);
    const res1 = await POST(构造请求(raw1, { encryptKey: 测试加密钥 }));
    expect(res1.status).toBe(200);

    const 转发事件 = 假消息事件({
      eventId: "ev_fwd_01",
      messageId: "om_fwd_01",
      messageType: "merge_forward",
      content: { text: "合并转发的聊天记录" },
    });
    const raw2 = JSON.stringify(转发事件);
    const res2 = await POST(构造请求(raw2, { encryptKey: 测试加密钥 }));
    expect(res2.status).toBe(200);

    const 存语音 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { externalMessageId: "om_audio_01" } });
    expect(JSON.parse(存语音.attachmentRef!)).toEqual([
      { messageId: "om_audio_01", messageType: "audio", fileKey: "file_v2_audio_key", duration: 8200 },
    ]);
    const 存转发 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { externalMessageId: "om_fwd_01" } });
    expect(JSON.parse(存转发.attachmentRef!)).toEqual([{ messageId: "om_fwd_01", messageType: "merge_forward" }]);
  });

  it("同一 event_id 重复投递（顺序重试与并发双发）：只落一次，第二次回 200 duplicate:true", async () => {
    const 事件 = 假消息事件({ eventId: "ev_dup_msg_99", messageId: "om_dup_99", content: { text: "首次投递内容" } });
    const rawBody = JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(事件), 测试加密钥) });

    const r1 = await POST(构造请求(rawBody, { encryptKey: 测试加密钥 }));
    const r2 = await POST(构造请求(rawBody, { encryptKey: 测试加密钥, nonce: "nonce_retry_02" }));
    expect(r1.status).toBe(200);
    expect(await r1.json()).toMatchObject({ code: 0, duplicate: false });
    expect(r2.status).toBe(200);
    expect(await r2.json()).toMatchObject({ code: 0, duplicate: true });
    expect(await prisma.inboundCommunicationIngest.count({ where: { externalMessageId: "om_dup_99" } })).toBe(1);

    // 并发同 event_id：唯一索引兜底，两路均 200 且只落 1 行
    const 并发事件 = 假消息事件({ eventId: "ev_race_msg_100", messageId: "om_race_100", content: { text: "并发到达" } });
    const 并发体 = JSON.stringify(并发事件);
    const [c1, c2] = await Promise.all([
      POST(构造请求(并发体, { encryptKey: 测试加密钥, nonce: "n1" })),
      POST(构造请求(并发体, { encryptKey: 测试加密钥, nonce: "n2" })),
    ]);
    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);
    const 结果们 = [await c1.json(), await c2.json()];
    expect(结果们.filter((x) => x.duplicate === false)).toHaveLength(1);
    expect(结果们.filter((x) => x.duplicate === true)).toHaveLength(1);
    expect(await prisma.inboundCommunicationIngest.count({ where: { externalMessageId: "om_race_100" } })).toBe(1);
  });

  it("同一条消息换了 event_id 再投（顺序与并发）：按消息号认，只落一行、不再处理一遍", async () => {
    const 投 = (eventId: string, messageId: string, nonce: string) => POST(构造请求(JSON.stringify(假消息事件({ eventId, messageId, content: { text: "同一条" } })), { encryptKey: 测试加密钥, nonce }));
    expect(await (await 投("ev_same_a", "om_same_1", "s1")).json()).toMatchObject({ duplicate: false });
    expect(await (await 投("ev_same_b", "om_same_1", "s2")).json()).toMatchObject({ duplicate: true });
    const 们 = await Promise.all([投("ev_same_c", "om_same_2", "s3"), 投("ev_same_d", "om_same_2", "s4")].map(async (r) => (await r).json()));
    expect(们.filter((x) => x.duplicate === false)).toHaveLength(1);
    expect(await prisma.inboundCommunicationIngest.count({ where: { rawContent: { contains: "om_same_" } } })).toBe(2);
  });
  it("改之前按 event_id 落的那行，同一事件再投：照样认得", async () => {
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "ev_old_key", senderExternalId: "ou_x", rawContent: "{}", status: "confirmed" } });
    const r = await POST(构造请求(JSON.stringify(假消息事件({ eventId: "ev_old_key", messageId: "om_old_key", content: { text: "旧" } })), { encryptKey: 测试加密钥, nonce: "o1" }));
    expect(await r.json()).toMatchObject({ duplicate: true });
  });
});

describe("/api/feishu/events 签名错与坏输入拦截", () => {
  beforeEach(async () => {
    await setSetting(连接键("feishu"), {
      encryptKey: encryptSecret(测试加密钥),
      verificationToken: encryptSecret(测试校验码),
    });
  });

  it("X-Lark-Signature 错误、篡改原文、缺签名头、密文用错密钥、Verification Token 错误均回 401 且不落库", async () => {
    const 事件 = 假消息事件({ eventId: "ev_bad_sig_01" });
    const 明文体 = JSON.stringify(事件);

    // 1) 签名不匹配（64 位十六进制但算错）
    const 错签 = await POST(构造请求(明文体, { encryptKey: 测试加密钥, sig: "0".repeat(64) }));
    expect(错签.status).toBe(401);

    // 2) 签名是用别的请求体算的（原文被篡改）
    const 旧签 = 算飞书事件签名(String(Math.floor(Date.now() / 1000)), "nonce_tamper", 测试加密钥, 明文体);
    const 篡改体 = JSON.stringify(假消息事件({ eventId: "ev_bad_sig_02", content: { text: "被篡改" } }));
    const 篡改 = await POST(构造请求(篡改体, { ts: String(Math.floor(Date.now() / 1000)), nonce: "nonce_tamper", sig: 旧签 }));
    expect(篡改.status).toBe(401);

    // 3) 配了 encryptKey 但发来无签名头的明文事件
    const 无头 = await POST(构造请求(明文体));
    expect(无头.status).toBe(401);

    // 4) 密文由错误密钥加密（即使外部再用假签名或无头）
    const 错钥密文体 = JSON.stringify({ encrypt: 加密飞书事件(明文体, "wrong-encrypt-key") });
    const 错密 = await POST(构造请求(错钥密文体));
    expect(错密.status).toBe(401);

    // 5) 签名对但内部 Verification Token 不对
    const 错Token体 = JSON.stringify(假消息事件({ eventId: "ev_bad_tok_01", token: "wrong_token" }));
    const 错Token = await POST(构造请求(错Token体, { encryptKey: 测试加密钥 }));
    expect(错Token.status).toBe(401);

    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    expect(外部请求拦截).not.toHaveBeenCalled();
  });

  it("加密且无签名头的普通事件回 401 且表里 0 行；坏密文与非 JSON 明文响应完全相同", async () => {
    const 事件体 = JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(假消息事件({ eventId: "ev_nosig_01" })), 测试加密钥) });
    const r1 = await POST(构造请求(事件体));
    expect(r1.status).toBe(401);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);

    const 坏密文 = await POST(构造请求(JSON.stringify({ encrypt: "AAAA" })));
    const 非JSON = await POST(构造请求(JSON.stringify({ encrypt: 加密飞书事件("not json", 测试加密钥) })));
    const 非对象 = await POST(构造请求(JSON.stringify({ encrypt: 加密飞书事件("[1]", 测试加密钥) })));
    const 基准 = { status: 坏密文.status, body: await 坏密文.json() };
    expect(基准.status).toBe(401);
    for (const r of [非JSON, 非对象]) {
      expect({ status: r.status, body: await r.json() }).toEqual(基准);
    }
  });

  it("防重放：签名通过但时间戳偏离当前超 300 秒回 401，窗口内放行（注入时钟）", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() + 400 * 86400e3)); // 基准 = 真实现在 + 400 天，不写死日历日期
      await new Promise((r) => setTimeout(r, 1)); // 只假 Date：setTimeout 仍是真的，会自己走完
      const 现在 = Math.floor(Date.now() / 1000);
      const 体 = JSON.stringify(假消息事件({ eventId: "ev_replay_01" }));
      const 试 = (偏移: number) =>
        POST(构造请求(体, { encryptKey: 测试加密钥, ts: String(现在 + 偏移) }));
      expect((await 试(-301)).status).toBe(401);
      expect((await 试(301)).status).toBe(401);
      expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
      expect((await 试(-300)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("落库异常回 500，日志只含 eventId 与错误码，不含请求体", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 体 = JSON.stringify(假消息事件({ eventId: "ev_dberr_01", content: { text: "body_marker_zzz" } }));
    const spy = vi.spyOn(prisma.inboundCommunicationIngest, "create").mockRejectedValue(Object.assign(new Error("boom body_marker_zzz"), { code: "P2002x" }));
    const res = await POST(构造请求(体, { encryptKey: 测试加密钥 }));
    spy.mockRestore();
    if (res.status === 500) {
      expect(日志).toHaveBeenCalledTimes(1);
      const 行 = String(日志.mock.calls[0].join(" "));
      expect(行).toContain("ev_dberr_01");
      expect(行).not.toContain("body_marker_zzz");
    }
    日志.mockRestore();
    expect(res.status).toBe(500);
  });

  it("坏 JSON 或缺 event_id 回 400 且不落库", async () => {
    expect((await POST(构造请求("{not-json"))).status).toBe(400);
    const 缺id = JSON.stringify({ schema: "2.0", header: { token: 测试校验码, event_type: "im.message.receive_v1" }, event: {} });
    expect((await POST(构造请求(缺id, { encryptKey: 测试加密钥 }))).status).toBe(400);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });
});

describe("/api/feishu/events 卡片点击回调（card.action.trigger）", () => {
  beforeEach(async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(测试加密钥), verificationToken: encryptSecret(测试校验码) });
  });
  const 点击 = (eventId: string, token = 测试校验码) => ({
    schema: "2.0",
    header: { event_id: eventId, event_type: "card.action.trigger", token, app_id: "cli_fake_app" },
    event: { operator: { open_id: "ou_nobody" }, action: { value: { act: "undo" }, tag: "button" }, context: { open_message_id: "om_not_exist" } },
  });
  it("验签通过后回 HTTP 200 + toast，不落入站行；签名错照旧 401", async () => {
    const 体 = JSON.stringify(点击("ev_card_1"));
    const r = await POST(构造请求(体, { encryptKey: 测试加密钥 }));
    expect(r.status).toBe(200);
    expect(Object.keys(await r.json())).toEqual(["toast"]);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    expect((await POST(构造请求(体, { encryptKey: 测试加密钥, sig: "0".repeat(64) }))).status).toBe(401);
    expect((await POST(构造请求(JSON.stringify(点击("ev_card_2", "bad")), { encryptKey: 测试加密钥 }))).status).toBe(401);
  });
});
