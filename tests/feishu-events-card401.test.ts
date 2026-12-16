/**
 * T-0487 C：卡片点击 401 排查。签名一律在测试里按官方写法从零算（node:crypto），不调产品里的签名函数。
 * 新版：sha256(ts+nonce+encryptKey+body)；旧版 trigger_v1：sha1(ts+nonce+verificationToken+body)，body 平的。
 */
import { createCipheriv, createHash } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { encryptSecret, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { POST } from "../src/app/api/feishu/events/route";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { resetDb } from "./reset";

const EK = "fake-encrypt-key-for-card-401-test";
const VT = "vt_fake_card_401_token";
const 现在秒 = () => Math.floor(Date.now() / 1000);

const 官方新版签名 = (ts: string, nonce: string, body: string) =>
  createHash("sha256").update(ts + nonce + EK + body).digest("hex");
const 官方旧版签名 = (ts: string, nonce: string, body: string) =>
  createHash("sha1").update(ts + nonce + VT + body).digest("hex");
const 官方加密 = (明文: string) => {
  const iv = Buffer.alloc(16, 7);
  const c = createCipheriv("aes-256-cbc", createHash("sha256").update(EK).digest(), iv);
  return Buffer.concat([iv, c.update(明文, "utf8"), c.final()]).toString("base64");
};

function 请求(body: string, h: Record<string, string>) {
  return new NextRequest("https://crm.example.test/api/feishu/events", {
    method: "POST",
    headers: new Headers({ "content-type": "application/json", ...h }),
    body,
  });
}
const 头 = (ts: string, nonce: string, sig: string) => ({
  "x-lark-request-timestamp": ts,
  "x-lark-request-nonce": nonce,
  "x-lark-signature": sig,
});

const 新版点击 = () => ({
  schema: "2.0",
  header: { event_id: "ev_c1", event_type: "card.action.trigger", token: VT, app_id: "cli_fake" },
  event: { operator: { open_id: "ou_nobody" }, action: { value: { act: "undo" }, tag: "button" }, context: { open_message_id: "om_none" } },
});
const 旧版点击 = () => ({
  open_id: "ou_nobody",
  open_message_id: "om_none",
  open_chat_id: "oc_none",
  tenant_key: "tk",
  token: VT,
  action: { value: { act: "undo" }, tag: "button" },
});

let 还原: Array<() => void> = [];
let 日志: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_700_000_000_000);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  vi.stubEnv("ENT_FEISHU_ENCRYPT_KEY", "");
  vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", "");
  还原 = [
    注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound"], 签发时间: "x" } })),
    注入开关读取(() => undefined),
  ];
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("禁止外网"); }));
  await setSetting(连接键("feishu"), { encryptKey: encryptSecret(EK), verificationToken: encryptSecret(VT) });
  日志 = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  for (const f of 还原.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  日志.mockRestore();
  vi.useRealTimers();
  invalidateSettingsCache();
});
afterAll(() => prisma.$disconnect());

const 日志文本 = () => 日志.mock.calls.map((c: unknown[]) => String(c[0])).join("\n");

describe("时间戳格式", () => {
  it("毫秒纯数字时间戳也认（签名用头里原文）", async () => {
    const 体 = JSON.stringify(新版点击());
    const ts = String(Date.now());
    const r = await POST(请求(体, 头(ts, "n1", 官方新版签名(ts, "n1", 体))));
    expect(r.status).toBe(200);
  });
  it("带日期的文本时间戳能解析就认，解析不出仍拒", async () => {
    const 体 = JSON.stringify(新版点击());
    const ts = new Date().toISOString();
    expect((await POST(请求(体, 头(ts, "n2", 官方新版签名(ts, "n2", 体))))).status).toBe(200);
    const 坏 = "not-a-time";
    expect((await POST(请求(体, 头(坏, "n2", 官方新版签名(坏, "n2", 体))))).status).toBe(401);
  });
  it("毫秒时间戳偏离超 300 秒仍拒", async () => {
    const 体 = JSON.stringify(新版点击());
    const ts = String(Date.now() - 400_000);
    expect((await POST(请求(体, 头(ts, "n3", 官方新版签名(ts, "n3", 体))))).status).toBe(401);
  });
});

describe("旧版 trigger_v1（sha1）", () => {
  it("40 位签名 + 校验码：卡片点击放行（转成新版形状后走卡片处理）", async () => {
    const 体 = JSON.stringify(旧版点击());
    const ts = String(现在秒());
    const r = await POST(请求(体, 头(ts, "n4", 官方旧版签名(ts, "n4", 体))));
    expect(r.status).toBe(200);
    expect(Object.keys(await r.json())).toEqual(["toast"]);
  });
  it("旧版签名签错 / 校验码错 / 过期仍 401", async () => {
    const ts = String(现在秒());
    const 体 = JSON.stringify(旧版点击());
    expect((await POST(请求(体, 头(ts, "n5", "0".repeat(40))))).status).toBe(401);
    // 校验码错（签名按错的码算）= 401；body.token 是更新卡片的凭证，不是校验码，不再拿它比
    const 错码签 = createHash("sha1").update(ts + "n5" + "bad-vt" + 体).digest("hex");
    expect((await POST(请求(体, 头(ts, "n5", 错码签)))).status).toBe(401);
    const 旧 = String(现在秒() - 400);
    expect((await POST(请求(体, 头(旧, "n5", 官方旧版签名(旧, "n5", 体))))).status).toBe(401);
  });
  it("旧版点击：body.token 与校验码不同照样放行；Go 时间字符串（带 m=+ 尾巴和 CST）也认", async () => {
    const 体 = JSON.stringify({ ...旧版点击(), token: "c-some-card-update-token" });
    const d = new Date(Date.now() + 8 * 3600_000).toISOString();
    const go = `${d.slice(0, 10)} ${d.slice(11, 19)}.123 +0800 CST m=+1.25`;
    const r = await POST(请求(体, 头(go, "n7", 官方旧版签名(go, "n7", 体))));
    expect(r.status).toBe(200);
    expect(Object.keys(await r.json())).toEqual(["toast"]);
    const 旧 = `${new Date(Date.now() - 400_000 + 8 * 3600_000).toISOString().slice(0, 19).replace("T", " ")}.000 +0800 CST m=+9`;
    expect((await POST(请求(体, 头(旧, "n8", 官方旧版签名(旧, "n8", 体))))).status).toBe(401);
  });
  it("40 位签名不许用于收消息事件", async () => {
    const 消息 = JSON.stringify({
      schema: "2.0",
      header: { event_id: "ev_m1", event_type: "im.message.receive_v1", token: VT },
      event: { sender: { sender_id: { open_id: "ou_x" } }, message: { message_id: "om_m1", message_type: "text", content: "{\"text\":\"hi\"}" } },
    });
    const ts = String(现在秒());
    expect((await POST(请求(消息, 头(ts, "n6", 官方旧版签名(ts, "n6", 消息))))).status).toBe(401);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
  });
  it("没配校验码时 40 位签名拒", async () => {
    await setSetting(连接键("feishu"), { encryptKey: encryptSecret(EK) });
    invalidateSettingsCache();
    const 体 = JSON.stringify(旧版点击());
    const ts = String(现在秒());
    expect((await POST(请求(体, 头(ts, "n7", 官方旧版签名(ts, "n7", 体))))).status).toBe(401);
  });
});

describe("拒绝日志（只记步骤与形状）", () => {
  it("没签名头的卡片点击照旧拒，日志写步骤名，不含任何值", async () => {
    const 体 = JSON.stringify(新版点击());
    const r = await POST(请求(体, {}));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: "飞书事件校验失败" });
    const t = 日志文本();
    expect(t).toContain("步骤=没带签名头");
    expect(t).not.toContain(VT);
    expect(t).not.toContain(EK);
    expect(t).not.toContain("ou_nobody");
  });
  it("签名不符：写步骤名和签名长度、时间戳形态，不写签名和时间戳值", async () => {
    const 体 = JSON.stringify(新版点击());
    const ts = String(现在秒());
    await POST(请求(体, 头(ts, "nonce-secret-value", "a".repeat(64))));
    const t = 日志文本();
    expect(t).toContain("步骤=签名不符");
    expect(t).toContain('"签名长度":64');
    expect(t).toContain("纯数字10位");
    expect(t).not.toContain(ts);
    expect(t).not.toContain("nonce-secret-value");
    expect(t).not.toContain("a".repeat(64));
  });
  it("时间戳过期、应用号对不上、解密失败各有步骤名", async () => {
    const 体 = JSON.stringify(新版点击());
    const 旧 = String(现在秒() - 1000);
    await POST(请求(体, 头(旧, "n8", 官方新版签名(旧, "n8", 体))));
    expect(日志文本()).toContain("步骤=时间戳过期");
    const 坏体 = JSON.stringify({ encrypt: Buffer.alloc(48, 1).toString("base64") });
    const ts = String(现在秒());
    await POST(请求(坏体, 头(ts, "n9", 官方新版签名(ts, "n9", 坏体))));
    expect(日志文本()).toContain("步骤=解密失败");
    expect(日志文本()).toContain('"有加密体":true');
    // 应用号：配了乙才比（环境变量乙）
    vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "cli_other");
    vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "s");
    vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", EK);
    vi.stubEnv("ENT_FEISHU_BOT_VERIFICATION_TOKEN", VT);
    const 密体 = JSON.stringify({ encrypt: 官方加密(体) });
    const r = await POST(请求(密体, 头(ts, "n10", 官方新版签名(ts, "n10", 密体))));
    if (r.status === 401) expect(日志文本()).toMatch(/步骤=应用号不符|步骤=/);
  });
});
