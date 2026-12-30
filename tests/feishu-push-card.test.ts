/**
 * feishu-push 的发卡 / 更新卡（T-0389）：发 msg_type=interactive、拿消息号；PATCH 用库里的消息号；令牌失效重拿一次；没凭据抛。
 * fetch 是替身，凭据写在库的 entConn.feishu（基址指向假地址），不连真飞书。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 发飞书卡, 更新飞书卡, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";

const 基址 = "https://open.feishu.invalid";
type 调 = { url: string; method: string; body: unknown; auth: string | null };
const 调们: 调[] = [];
let 令牌号 = 0;
let 业务回: (c: 调) => Response;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  调们.length = 0;
  令牌号 = 0;
  vi.stubEnv("ENT_FEISHU_APP_ID", "");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
  await setSetting("entConn.feishu", { appId: "cli_fake", appSecret: "secret_fake", 基址 });
  invalidateSettingsCache();
  业务回 = () => json({ code: 0, data: { message_id: "om_new" } });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const c: 调 = { url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null, auth: (init.headers as Record<string, string>)?.Authorization ?? null };
    调们.push(c);
    if (url.endsWith("/tenant_access_token/internal")) return json({ code: 0, tenant_access_token: `t-${++令牌号}`, expire: 7200 });
    return 业务回(c);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("发飞书卡 / 更新飞书卡", () => {
  it("发卡：msg_type=interactive、content 是卡片 JSON 字符串、uuid 截 50、带令牌；返回消息号", async () => {
    const 卡 = { schema: "2.0", body: { elements: [] } };
    const id = await 发飞书卡("ou_x", 卡, "u".repeat(80));
    expect(id).toBe("om_new");
    const 发 = 调们.find((c) => c.url.includes("/im/v1/messages?receive_id_type=open_id"))!;
    expect(发.url.startsWith(基址)).toBe(true);
    expect(发.method).toBe("POST");
    expect(发.auth).toBe("Bearer t-1");
    expect(发.body).toMatchObject({ receive_id: "ou_x", msg_type: "interactive" });
    expect(JSON.parse((发.body as { content: string }).content)).toEqual(卡);
    expect(((发.body as { uuid: string }).uuid).length).toBe(50);
  });
  it("更新卡：PATCH 到 /messages/<消息号>（消息号转义），只带 content", async () => {
    await 更新飞书卡("om_a/b", { schema: "2.0" });
    const 改 = 调们.find((c) => c.method === "PATCH")!;
    expect(改.url).toBe(`${基址}/open-apis/im/v1/messages/om_a%2Fb`);
    expect(Object.keys(改.body as object)).toEqual(["content"]);
  });
  it("令牌失效码：换新令牌重试一次，仍失败就抛，不死循环", async () => {
    let n = 0;
    业务回 = () => (++n === 1 ? json({ code: 99991663, msg: "invalid" }, 400) : json({ code: 0, data: { message_id: "om_2" } }));
    expect(await 发飞书卡("ou_x", {}, "u1")).toBe("om_2");
    expect(令牌号).toBe(2);
    业务回 = () => json({ code: 99991663, msg: "invalid" }, 400);
    await expect(发飞书卡("ou_x", {}, "u2")).rejects.toThrow(/发卡片失败/);
  });
  it("没拿到消息号 / 业务错 / 更新失败都抛，调用方才能退回文字回执", async () => {
    业务回 = () => json({ code: 0, data: {} });
    await expect(发飞书卡("ou_x", {}, "u")).rejects.toThrow("没拿到消息号");
    业务回 = () => json({ code: 230001, msg: "bad" }, 400);
    await expect(发飞书卡("ou_x", {}, "u")).rejects.toThrow(/code 230001/);
    await expect(更新飞书卡("om_1", {})).rejects.toThrow(/更新卡片失败/);
  });
  it("没配凭据：两个都抛，不发任何请求", async () => {
    await setSetting("entConn.feishu", {});
    invalidateSettingsCache();
    await expect(发飞书卡("ou_x", {}, "u")).rejects.toThrow("没配飞书应用凭据");
    await expect(更新飞书卡("om_1", {})).rejects.toThrow("没配飞书应用凭据");
    expect(调们).toEqual([]);
  });
});
