/**
 * 配了乙（收消息机器人）后的认人：union_id → 甲 open_id → User.feishuOpenId。
 * 覆盖：认出 / 没绑定 / 暂时查不到（权限、网络、没带 union_id）分开；缓存（注入时钟）与解绑 / 停用立刻不认；
 * 飞书消息页列表可见（乙 open_id 的行本人看得到）；卡片点击；入站直写的回执话；没配乙回归。假飞书、编造数据，不依赖今天。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));

import { 认发送人, 我的发送号们, 取UnionId, 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 回执未绑成员话, 回执暂时查不到话, 回执查不到权限话 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

const T0 = 1_800_000_000_000; // 固定时钟
const 乙号 = "ou_bot_side_1";
const 乙号2 = "ou_bot_side_2";
const 联 = "on_union_1";
const 联2 = "on_union_2";
const 甲号 = "ou_jia_1";

const 事件原文 = (union: string | null, 乙open: string, mid = "om_1") =>
  JSON.stringify({ header: { app_id: "cli_bot" }, event: { sender: { sender_id: { open_id: 乙open, ...(union ? { union_id: union } : {}) } }, message: { message_id: mid, message_type: "text", content: JSON.stringify({ text: "聊了报价" }) } } });

type 通讯录应答 = Record<string, { code: number; open_id?: string; status?: number }> ;
let 通讯录: 通讯录应答 = {};
let 查询次数 = 0;
const 假飞书 = () =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("tenant_access_token")) return new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200 }), { status: 200 });
    const m = /contact\/v3\/users\/([^?]+)\?user_id_type=union_id/.exec(url);
    if (!m) throw new Error("禁止访问真实飞书");
    查询次数++;
    const 应 = 通讯录[decodeURIComponent(m[1])] ?? { code: 41012, status: 400 };
    return new Response(JSON.stringify(应.code === 0 ? { code: 0, data: { user: { open_id: 应.open_id, union_id: m[1] } } } : { code: 应.code }), { status: 应.status ?? 200 });
  }));

let 我: SessionUser;
let 我id = "";
let seq = 0;
const 配乙 = () => {
  vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "cli_bot");
  vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "bot_secret_fake");
  vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", "bot_key_fake_0123456789");
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
};
const 落 = (sender: string, rawContent: string, status = "draft", 成员id?: string) =>
  prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `bi${++seq}`, senderExternalId: sender, rawContent, status, draftJson: JSON.stringify({ 文: "原文", 卡: null, 候选: [], 原因: "x", ...(成员id ? { 成员id, 成员甲号: 成员id === 我id ? 甲号 : "ou_jia_other_person" } : {}) }) } });

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  清认人缓存();
  清飞书推送令牌();
  清回执记录();
  查询次数 = 0;
  通讯录 = { [联]: { code: 0, open_id: 甲号 } };
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  vi.stubEnv("ENT_FEISHU_APP_ID", "");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 甲号 } });
  我id = u.id;
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => prisma.$disconnect());

describe("认发送人（配了乙）", () => {
  it("union_id 查到甲 open_id、库里绑着在用的人 → 认出", async () => {
    配乙(); 假飞书();
    const r = await 认发送人({ openId: 乙号, unionId: 联 });
    expect(r).toMatchObject({ ok: true, 我: { id: 我id } });
  });
  it("没绑定 与 暂时查不到 分开：库里没这人 / 通讯录没这人 = 没绑定；权限不足 / 网络错 / 没带 union_id = 暂时查不到", async () => {
    配乙(); 假飞书();
    通讯录[联2] = { code: 0, open_id: "ou_jia_not_bound" };
    expect(await 认发送人({ openId: 乙号, unionId: 联2 })).toMatchObject({ ok: false, 原因: "没绑定" });
    expect(await 认发送人({ openId: 乙号, unionId: "on_nobody" })).toMatchObject({ ok: false, 原因: "没绑定" });
    通讯录[联2] = { code: 41050, status: 400 };
    清认人缓存();
    expect(await 认发送人({ openId: 乙号, unionId: 联2 })).toMatchObject({ ok: false, 原因: "暂时查不到", 细: "没权限" });
    通讯录[联2] = { code: 40003, status: 500 };
    expect(await 认发送人({ openId: 乙号, unionId: 联2 })).toMatchObject({ ok: false, 原因: "暂时查不到", 细: "出错" });
    expect(await 认发送人({ openId: 乙号, unionId: null })).toMatchObject({ ok: false, 原因: "暂时查不到", 细: "没带身份" });
  });
  it("不按姓名认、不拿乙 open_id 直接对库：库里碰巧有同名 / 同号的人也不认", async () => {
    配乙(); 假飞书();
    await prisma.user.create({ data: { email: "o", name: "另一位", title: "销售", role: "SALES", password: "x", feishuOpenId: 乙号 } });
    通讯录[联2] = { code: 41050, status: 400 };
    expect((await 认发送人({ openId: 乙号, unionId: 联2 })).ok).toBe(false);
  });
  it("缓存：10 分钟内不再查（注入时钟），过期重查；解绑 / 停用后缓存还在也立刻不认", async () => {
    配乙(); 假飞书();
    let t = T0;
    const 依 = { 现在: () => t };
    expect((await 认发送人({ openId: 乙号, unionId: 联 }, 依)).ok).toBe(true);
    expect(查询次数).toBe(1);
    t += 9 * 60_000;
    expect((await 认发送人({ openId: 乙号, unionId: 联 }, 依)).ok).toBe(true);
    expect(查询次数).toBe(1);
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: null } });
    expect(await 认发送人({ openId: 乙号, unionId: 联 }, 依)).toMatchObject({ ok: false, 原因: "没绑定" });
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: 甲号, active: false } });
    expect(await 认发送人({ openId: 乙号, unionId: 联 }, 依)).toMatchObject({ ok: false, 原因: "没绑定" });
    expect(查询次数).toBe(1);
    await prisma.user.update({ where: { id: 我id }, data: { active: true } });
    t += 2 * 60_000; // 共 11 分钟：过期，重查
    expect((await 认发送人({ openId: 乙号, unionId: 联 }, 依)).ok).toBe(true);
    expect(查询次数).toBe(2);
  });
  it("失败不进缓存：这次查不到，下次通讯录好了就认得出", async () => {
    配乙(); 假飞书();
    通讯录[联] = { code: 41050, status: 400 };
    expect((await 认发送人({ openId: 乙号, unionId: 联 })).ok).toBe(false);
    通讯录[联] = { code: 0, open_id: 甲号 };
    expect((await 认发送人({ openId: 乙号, unionId: 联 })).ok).toBe(true);
  });
  it("没配乙（回归）：直接按库里 open_id 认，不查飞书", async () => {
    假飞书();
    expect((await 认发送人({ openId: 甲号, unionId: null })).ok).toBe(true);
    expect(await 认发送人({ openId: 乙号, unionId: 联 })).toMatchObject({ ok: false, 原因: "没绑定" });
    expect(查询次数).toBe(0);
  });
  it("取UnionId：事件原文 / 卡片回调 operator 都能取，坏 JSON 不抛", () => {
    expect(取UnionId(事件原文(联, 乙号))).toBe(联);
    expect(取UnionId({ event: { operator: { open_id: "x", union_id: 联2 } } })).toBe(联2);
    expect(取UnionId("{坏")).toBeNull();
    expect(取UnionId("{}")).toBeNull();
  });
});

describe("飞书消息页列表：senderExternalId 是乙 open_id", () => {
  it("配了乙：本人看得到行上记了自己成员id 的行（不外呼飞书），看不到别人的和没记成员id 的；没配乙回归：按甲 open_id", async () => {
    配乙(); 假飞书();
    const 别人 = await prisma.user.create({ data: { email: "o2", name: "别人", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_jia_other_person" } });
    const 自己 = await 落(乙号, 事件原文(联, 乙号, "om_a"), "draft", 我id);
    await 落(乙号2, 事件原文(联2, 乙号2, "om_b"), "draft", 别人.id);
    await 落("ou_bot_side_3", 事件原文("on_unknown", "ou_bot_side_3", "om_c"));
    const 列 = await 待确认列表(我);
    expect(列.map((x) => x.id)).toEqual([自己.id]);
    expect(列[0]).toMatchObject({ 发送人: "becky" });
    expect(查询次数).toBe(0);
    expect(await 我的发送号们(我id)).toEqual([甲号]);
    // 回归：没配乙时 senderExternalId = 甲 open_id 的行照旧可见
    vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "");
    const 老 = await 落(甲号, "{}");
    expect((await 待确认列表(我)).map((x) => x.id)).toEqual([老.id]);
  });
  it("配了乙、行上没记成员id（没绑定 / 暂时查不到）：本人不放行（不猜、不外呼）", async () => {
    配乙(); 假飞书();
    通讯录[联] = { code: 99991672, status: 400 };
    await 落(乙号, 事件原文(联, 乙号));
    expect(await 待确认列表(我)).toEqual([]);
  });
});

describe("入站直写：认人失败的回执话", () => {
  const 假发 = () => {
    const 发们: string[] = [];
    return { 发们, 发: async (_o: string, m: { 正文: string }) => void 发们.push(m.正文) };
  };
  it("通讯录权限不足 → 不写、回执说权限；网络错 → 暂时查不到；没绑定 → 未绑成员话", async () => {
    配乙(); 假飞书();
    for (const [应, 期望, 结果] of [
      [{ code: 41050, status: 400 }, 回执查不到权限话, "暂时查不到"],
      [{ code: 40003, status: 500 }, 回执暂时查不到话, "暂时查不到"],
      [{ code: 0, open_id: "ou_jia_not_bound" }, 回执未绑成员话, "未绑成员"],
    ] as const) {
      清认人缓存(); 清回执记录();
      通讯录[联] = 应 as 通讯录应答[string];
      const 行 = await 落(乙号, 事件原文(联, 乙号, `om_${++seq}`), "pending");
      const { 发们, 发 } = 假发();
      const r = await 处理入站消息(行.id, { 回执发: 发 });
      expect(r.结果).toBe(结果);
      expect(发们).toEqual([期望]);
      expect(await prisma.followUp.count()).toBe(0);
      expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).status).toBe("pending");
    }
  });
  it("认出了 → 走原来的流程（这里出卡替身给一张写入卡，写在本人名下）", async () => {
    配乙(); 假飞书();
    const 客户 = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我id } });
    const 行 = await 落(乙号, 事件原文(联, 乙号, "om_ok").replace("聊了报价", "星河贸易有限公司的王总聊了报价"), "pending");
    const { 发们, 发 } = 假发();
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户.id, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    let 写者 = "";
    const r = await 处理入站消息(行.id, {
      出卡: async () => ({ 卡们: [卡] }),
      写卡: async (u, c) => { 写者 = u.id; return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu1" } }; },
      回执发: 发,
      卡: { 不发卡: true },
    });
    expect(r.结果).toBe("已写入");
    expect(写者).toBe(我id);
    expect(发们.length).toBe(1);
  });
});

describe("卡片点击回调：点的人 = 发送人（乙 open_id 比对）再按 union_id 认成员", () => {
  const 回调 = (消息号: string, 谁: string, 回执 = false) => ({
    header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
    event: { operator: { open_id: 谁, union_id: 回执 ? undefined : 联 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: 消息号 } },
  });
  async function 草稿卡() {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `ca${++seq}`, senderExternalId: 乙号, rawContent: 事件原文(联, 乙号), status: "draft", draftJson: JSON.stringify({ 文: "原文", 卡: null, 候选: [], 原因: "x" }) } });
    const 消息号 = `om_${行.id}`;
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "星河", 要点: "x", 附: [], 待办卡: [] }), 消息号 });
    return { 行, 消息号 };
  }
  it("别人（乙 open_id 不同）点 → 不是你的；本人点、通讯录权限不足 → 暂时没能确认身份，不处理", async () => {
    配乙(); 假飞书();
    const { 消息号 } = await 草稿卡();
    const 依 = { 现在: () => T0, 更新卡: async () => {} };
    const a = await 处理卡片回调(回调(消息号, 乙号2), 依);
    expect(a.响应.toast.content).toContain("不是你的");
    通讯录[联] = { code: 41050, status: 400 };
    const b = await 处理卡片回调(回调(消息号, 乙号), 依);
    expect(b.响应.toast.type).toBe("error");
    expect(b.响应.toast.content).toContain("暂时没能确认");
  });
  it("本人点、认得出 → 通过认人这一关（走到后面的处理，不是「没有绑定」）", async () => {
    配乙(); 假飞书();
    const { 消息号 } = await 草稿卡();
    const r = await 处理卡片回调(回调(消息号, 乙号), { 现在: () => T0, 更新卡: async () => {} });
    await r.后台;
    expect(r.响应.toast.content).not.toContain("没有绑定");
    expect(r.响应.toast.content).not.toContain("暂时没能确认");
    expect(r.响应.toast.content).not.toContain("不是你的");
  });
  it("没带 operator.union_id 的回调也认得出：用行上存的事件里的 union_id", async () => {
    配乙(); 假飞书();
    const { 消息号 } = await 草稿卡();
    const r = await 处理卡片回调(回调(消息号, 乙号, true), { 现在: () => T0, 更新卡: async () => {} });
    await r.后台;
    expect(r.响应.toast.content).not.toContain("没有绑定");
  });
});
