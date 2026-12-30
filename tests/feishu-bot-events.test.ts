/**
 * 飞书收消息用单独的机器人应用（乙）：凭据判定、事件验签只认乙、header.app_id、令牌缓存按应用分开、通讯录真查的错误分类。
 * 假凭据、假 fetch，不连真飞书；没配乙的回归（行为同以前）一起钉住。时刻不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { encryptSecret, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { POST } from "../src/app/api/feishu/events/route";
import { 加密飞书事件, 算飞书事件签名 } from "@/packs/feishu/lib/feishu-events";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 入站凭据, 推送凭据, 发飞书卡, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 真查, 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { resetDb } from "./reset";

const 乙钥 = "bot-fake-encrypt-key-0123456789ab";
const 乙码 = "bot_fake_verify_token";
const 甲钥 = "jia-fake-encrypt-key-0123456789ab";
const 甲码 = "jia_fake_verify_token";
const 乙appId = "cli_bot_fake";
const T0 = 1_800_000_000_000; // 固定时钟：只冻 Date，签名时间戳和被测代码的防重放窗口用同一个钟

const 乙环境 = (o: Record<string, string> = {}) => {
  vi.stubEnv("ENT_FEISHU_BOT_APP_ID", 乙appId);
  vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "bot_secret_fake");
  vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", 乙钥);
  vi.stubEnv("ENT_FEISHU_BOT_VERIFICATION_TOKEN", 乙码);
  for (const [k, v] of Object.entries(o)) vi.stubEnv(k, v);
};

function 请求(raw: string, key: string) {
  const headers = new Headers({ "content-type": "application/json" });
  headers.set("x-lark-request-timestamp", String(Math.floor(T0 / 1000)));
  headers.set("x-lark-request-nonce", "n1");
  headers.set("x-lark-signature", 算飞书事件签名(headers.get("x-lark-request-timestamp")!, "n1", key, raw));
  return new NextRequest("https://crm.example.test/api/feishu/events", { method: "POST", headers, body: raw });
}
const 消息事件 = (p: { eventId: string; appId?: string | null; token: string }) => ({
  schema: "2.0",
  header: { event_id: p.eventId, event_type: "im.message.receive_v1", token: p.token, ...(p.appId === null ? {} : { app_id: p.appId ?? 乙appId }) },
  event: {
    sender: { sender_id: { open_id: "ou_bot_side", union_id: "on_fake_union_1" }, sender_type: "user" },
    message: { message_id: "om_x1", message_type: "text", content: JSON.stringify({ text: "hi" }) },
  },
});
const 发加密 = (事件: unknown, key: string) => POST(请求(JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(事件), key) }), key));

let 还原: Array<() => void> = [];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  清认人缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  vi.stubEnv("ENT_FEISHU_APP_ID", "");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
  还原 = [
    注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound"], 签发时间: "x" } })),
    注入开关读取(() => undefined),
  ];
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("禁止访问真实飞书"); }));
});
afterEach(() => {
  vi.useRealTimers();
  for (const f of 还原.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  invalidateSettingsCache();
});
afterAll(() => prisma.$disconnect());

describe("乙凭据判定", () => {
  it("没 APP_ID = 没配；有 APP_ID 缺 SECRET = 不全；缺 ENCRYPT_KEY（含只配 TOKEN）= 不全；只配 ENCRYPT_KEY = 齐", () => {
    expect(读机器人配置({}).状态).toBe("没配");
    expect(读机器人配置({ ENT_FEISHU_BOT_APP_SECRET: "s", ENT_FEISHU_BOT_ENCRYPT_KEY: "k" }).状态).toBe("没配");
    expect(读机器人配置({ ENT_FEISHU_BOT_APP_ID: "a", ENT_FEISHU_BOT_ENCRYPT_KEY: "k" }).状态).toBe("不全");
    expect(读机器人配置({ ENT_FEISHU_BOT_APP_ID: "a", ENT_FEISHU_BOT_APP_SECRET: "s" }).状态).toBe("不全");
    expect(读机器人配置({ ENT_FEISHU_BOT_APP_ID: "a", ENT_FEISHU_BOT_APP_SECRET: "s", ENT_FEISHU_BOT_VERIFICATION_TOKEN: " t " }).状态).toBe("不全");
    expect(读机器人配置({ ENT_FEISHU_BOT_APP_ID: "a", ENT_FEISHU_BOT_APP_SECRET: "s", ENT_FEISHU_BOT_ENCRYPT_KEY: " k " })).toEqual({
      状态: "齐",
      凭据: { appId: "a", appSecret: "s", encryptKey: "k", verificationToken: null },
    });
  });
});

describe("/api/feishu/events 配了乙", () => {
  it("乙的 key / token / app_id 都对 → 200 落库；甲库里的配置完全不参与", async () => {
    乙环境();
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(甲钥), verificationToken: encryptSecret(甲码) });
    invalidateSettingsCache();
    const r = await 发加密(消息事件({ eventId: "ev_b1", token: 乙码 }), 乙钥);
    expect(r.status).toBe(200);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(1);
  });

  it("用甲的 key 签 / 加密 → 401，不落库（不落回甲）", async () => {
    乙环境();
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(甲钥), verificationToken: encryptSecret(甲码) });
    invalidateSettingsCache();
    const r = await 发加密(消息事件({ eventId: "ev_b2", token: 甲码 }), 甲钥);
    expect(r.status).toBe(401);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("header.app_id 与乙不符 / 没带 → 401 不落库；卡片回调同样拒", async () => {
    乙环境();
    for (const [i, appId] of [["x1", "cli_jia_other"], ["x2", null]] as const) {
      const r = await 发加密(消息事件({ eventId: `ev_${i}`, token: 乙码, appId }), 乙钥);
      expect(r.status).toBe(401);
    }
    const 卡 = { schema: "2.0", header: { event_id: "ev_c1", event_type: "card.action.trigger", token: 乙码, app_id: "cli_jia_other" }, event: {} };
    expect((await 发加密(卡, 乙钥)).status).toBe(401);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });

  it("配了但不全（缺 SECRET）→ 503，哪怕甲的库里配齐了", async () => {
    乙环境({ ENT_FEISHU_BOT_APP_SECRET: "" });
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(甲钥), verificationToken: encryptSecret(甲码) });
    invalidateSettingsCache();
    const r = await 发加密(消息事件({ eventId: "ev_b3", token: 甲码 }), 甲钥);
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain(乙钥);
  });

  it("配了但两把验证密钥都缺 → 503", async () => {
    乙环境({ ENT_FEISHU_BOT_ENCRYPT_KEY: "", ENT_FEISHU_BOT_VERIFICATION_TOKEN: "" });
    const r = await POST(请求(JSON.stringify({ type: "url_verification", challenge: "c" }), 乙钥));
    expect(r.status).toBe(503);
  });

  it("只配 VERIFICATION_TOKEN 没配 ENCRYPT_KEY → 判不全，503", async () => {
    乙环境({ ENT_FEISHU_BOT_ENCRYPT_KEY: "" });
    const r = await POST(请求(JSON.stringify({ type: "url_verification", token: 乙码, challenge: "c" }), 乙钥));
    expect(r.status).toBe(503);
  });

  it("url_verification 用乙的 key / token 回 challenge", async () => {
    乙环境();
    const r = await POST(请求(JSON.stringify({ type: "url_verification", token: 乙码, challenge: "ch_b" }), 乙钥));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ challenge: "ch_b" });
  });
});

describe("没配乙：行为和以前一样（回归）", () => {
  it("只认甲库里的 key / token；header.app_id 随便什么都不校验", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(甲钥), verificationToken: encryptSecret(甲码) });
    invalidateSettingsCache();
    const r = await 发加密(消息事件({ eventId: "ev_a1", token: 甲码, appId: "cli_whatever" }), 甲钥);
    expect(r.status).toBe(200);
    expect((await 发加密(消息事件({ eventId: "ev_a2", token: 乙码 }), 乙钥)).status).toBe(401);
  });

  it("入站凭据 = 推送凭据（同一个甲）", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
    expect(await 入站凭据()).toEqual(await 推送凭据());
    expect((await 入站凭据())?.appId).toBe("cli_jia");
  });
});

describe("令牌与发卡：乙 / 甲各用各的", () => {
  const 假飞书 = () => {
    const 拿令牌: string[] = [];
    const 发卡用: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { body?: string; headers?: Record<string, string> }) => {
        if (url.includes("tenant_access_token")) {
          const id = JSON.parse(init.body!).app_id as string;
          拿令牌.push(id);
          return new Response(JSON.stringify({ code: 0, tenant_access_token: `t-${id}`, expire: 7200 }), { status: 200 });
        }
        发卡用.push(init.headers!.Authorization);
        return new Response(JSON.stringify({ code: 0, data: { message_id: "om_sent" } }), { status: 200 });
      }),
    );
    return { 拿令牌, 发卡用 };
  };

  it("配了乙：发卡用乙的令牌；交替用甲 / 乙不互相顶掉缓存（各只取一次令牌）", async () => {
    乙环境();
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
    const 假 = 假飞书();
    await 发飞书卡("ou_x", { a: 1 }, "u1");
    await 发飞书卡("ou_x", { a: 1 }, "u2");
    const { 飞书租户令牌 } = await import("@/packs/feishu/lib/feishu-push");
    await 飞书租户令牌((await 推送凭据())!); // 甲（通知 / 登录 / jsapi 用的）
    await 发飞书卡("ou_x", { a: 1 }, "u3");
    await 飞书租户令牌((await 推送凭据())!);
    expect(假.拿令牌).toEqual([乙appId, "cli_jia"]);
    expect(假.发卡用).toEqual(["Bearer t-cli_bot_fake", "Bearer t-cli_bot_fake", "Bearer t-cli_bot_fake"]);
  });

  it("配了乙但不全：发卡直接失败、不拿甲的令牌去发", async () => {
    乙环境({ ENT_FEISHU_BOT_APP_SECRET: "" });
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
    const 假 = 假飞书();
    await expect(发飞书卡("ou_x", {}, "u")).rejects.toThrow("没配飞书应用凭据");
    expect(假.拿令牌).toEqual([]);
  });

  it("没配乙：发卡用甲的令牌（回归）", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
    const 假 = 假飞书();
    await 发飞书卡("ou_x", {}, "u");
    expect(假.发卡用).toEqual(["Bearer t-cli_jia"]);
  });
});

describe("通讯录真查（union_id → 甲 open_id）错误分类", () => {
  const 回 = (body: unknown, status = 200) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("tenant_access_token")
        ? new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200 }), { status: 200 })
        : new Response(JSON.stringify(body), { status })));
  beforeEach(() => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
  });
  it("成功取 open_id", async () => {
    回({ code: 0, data: { user: { open_id: "ou_jia_1", union_id: "on_1" } } });
    expect(await 真查("on_1")).toEqual({ ok: true, openId: "ou_jia_1" });
  });
  it("41050 / 99991672 / HTTP 403 = 没权限；41012 = 没找到；别的码 = 出错", async () => {
    回({ code: 41050 }, 400);
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "没权限" });
    回({ code: 99991672 }, 400);
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "没权限" });
    回({}, 403);
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "没权限" });
    回({ code: 41012 }, 400);
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "没找到" });
    回({ code: 40003 }, 500);
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "出错" });
  });
  it("网络错 = 出错，不抛", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("断网"); }));
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "出错" });
  });
});
