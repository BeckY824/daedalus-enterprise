/**
 * T-1381：网页「飞书消息」页记售后回访。帮手照 feishu-after-sale.test.ts；直接调页上的服务端动作，
 * 写入走真 applyProposal，数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 真写入链（applyProposal → saveFollowUp）要认得当前人：身份取自测试里建的那位销售
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => ({ id: 我, name: "becky", email: "me", role: "SALES", title: "" }),
}));

import { 挑客户写入飞书入站 } from "@/packs/feishu/ui/feishu-inbox/actions";
import { 存态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import type { SessionUser } from "@/lib/auth";
import { 页上只有交付话 } from "@/packs/feishu/lib/feishu-page-after-sale";
import { 售后项目变了话 } from "@/packs/feishu/lib/feishu-after-sale";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

/** 固定的建项时刻：只用来让两个同名项目落在不同的日子 */
const 固定钟 = 1_700_000_000_000;
const 号我 = "ou_me";
let 我 = "";
let 客户 = "";
let seq = 0;

const 建项目 = (n: string, 额外: Record<string, unknown> = {}) => defaultClient.project.create({ data: { name: n, customerId: 客户, ownerId: 我, creatorId: 我, ...额外 } });
const 交付 = (n: string, 额外: Record<string, unknown> = {}) => 建项目(n, { result: "交付结清", ...额外 });
const 同事 = async () => (await defaultClient.user.create({ data: { email: "t", name: "同事", title: "销售", role: "SALES", password: "x" } })).id;
const 沟通们 = () => defaultClient.followUp.findMany({ where: { customerId: 客户 }, include: { projectNode: true } });

const 当前人 = () => ({ id: 我, name: "becky", role: "SALES" }) as unknown as SessionUser;

async function 待写行() {
  const 草 = { 文: "聊了报价", 卡: { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }, 候选: [客户], 原因: "认出多位" };
  const 行 = await defaultClient.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify(草) } });
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "选", 附: [] }), 消息号: `om_${行.id}` });
  return 行.id;
}
/** 页上点一下：项目、联系人、售后钮 */
const 写 = (行: string, 项?: string, 人?: string, 售后?: boolean) => 以谁的身份(我, () => 挑客户写入飞书入站(行, 客户, 项, 人, undefined, 售后));
const 点售后 = (行: string, 项: string, 人?: string) => 写(行, 项, 人, true);

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.clear();
  开关.set("feishu-inbound", true);
  const u = await defaultClient.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await defaultClient.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  客户 = (await defaultClient.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("飞书消息页记售后回访", () => {
  it("只有 1 个已交付项目、没点项目：不写，回可点的清单", async () => {
    const 甲 = await 交付("甲");
    const r = await 写(await 待写行());
    expect(r).toEqual({ ok: false, error: 页上只有交付话, 售后: { 项们: [{ id: 甲.id, 字: "甲" }] } });
    expect(await 沟通们()).toEqual([]);
  });
  it("点了项目：写成，沟通挂那个项目、是售后回访", async () => {
    const 甲 = await 交付("甲");
    expect(await 点售后(await 待写行(), 甲.id)).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ afterSale: true, projectNode: { projectId: 甲.id } }]);
  });
  it("连点两下：只一条", async () => {
    const 甲 = await 交付("甲");
    const 行 = await 待写行();
    await Promise.all([点售后(行, 甲.id), 点售后(行, 甲.id)]);
    await 点售后(行, 甲.id);
    expect(await 沟通们()).toHaveLength(1);
  });
  it("同名两个：钮上带「MM-DD 建」", async () => {
    await 交付("甲", { createdAt: new Date(固定钟) });
    await 交付("甲", { createdAt: new Date(固定钟 - 3 * 86_400_000) });
    const r = await 写(await 待写行());
    const 字 = !r.ok ? r.售后!.项们.map((p) => p.字) : [];
    expect(字).toHaveLength(2);
    for (const x of 字) expect(x).toMatch(/^甲 \d\d-\d\d 建$/);
    expect(new Set(字).size).toBe(2);
  });
  it("超过五个：全列", async () => {
    for (let i = 0; i < 7; i++) await 交付(`项目${i}`);
    const r = await 写(await 待写行());
    expect(!r.ok && r.售后?.项们.map((p) => p.字).sort()).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `项目${i}`));
  });
  it("点之前撤回交付结清：不写，回现在的项目", async () => {
    const 甲 = await 交付("甲");
    const 行 = await 待写行();
    await 写(行);
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: null } });
    const r = await 点售后(行, 甲.id);
    expect(r).toMatchObject({ ok: false, error: 售后项目变了话, 项目已变: true, 项目们: [{ id: 甲.id }] });
    expect(r).not.toHaveProperty("售后");
    expect(await 沟通们()).toEqual([]);
  });
  it("点之前新建了在推项目：不写，回现在的项目", async () => {
    const 甲 = await 交付("甲");
    const 行 = await 待写行();
    await 写(行);
    const 乙 = await 建项目("乙");
    const r = await 点售后(行, 甲.id);
    expect(r).toMatchObject({ ok: false, error: 售后项目变了话, 项目已变: true, 项目们: [{ id: 乙.id }] });
    expect(await 沟通们()).toEqual([]);
  });
  it.each([["没有项目", false], ["只有丢单项目", true]])("%s、我能建项目：给「去建项目」", async (_n, 丢单) => {
    if (丢单) await 建项目("丢了", { result: "丢单" });
    const r = await 写(await 待写行());
    expect(r).toMatchObject({ ok: false, 建项目: 客户 });
    expect(r).not.toHaveProperty("售后");
    expect(await 沟通们()).toEqual([]);
  });
  it.each([["没有项目", false], ["只有丢单项目", true]])("%s、我不能建项目：只有原话", async (_n, 丢单) => {
    if (丢单) await 建项目("丢了", { result: "丢单" });
    await defaultClient.entMember.deleteMany({ where: { userId: 我 } });
    忘掉企业版范围();
    const r = await 写(await 待写行());
    expect(r).toMatchObject({ ok: false, error: expect.any(String) });
    expect(r).not.toHaveProperty("建项目");
    expect(r).not.toHaveProperty("售后");
    expect(await 沟通们()).toEqual([]);
  });
  it("客户在公海：不写，照现有的话，不出售后钮", async () => {
    const 他 = await 同事();
    const 甲 = await 交付("甲", { ownerId: 他, creatorId: 他 });
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 他 } });
    await defaultClient.customerPool.create({ data: { customerId: 客户 } });
    忘掉企业版范围();
    const 行 = await 待写行();
    const 原 = await 以谁的身份(我, () => 挑客户写入(当前人(), 行, 客户));
    const 首 = await 写(行);
    expect(首).toEqual(原);
    // 拿着旧售后钮点：说项目有变化，现有的话跟在后面（页上连着显示）
    const 旧钮 = await 点售后(行, 甲.id);
    expect(旧钮).toEqual({ ok: false, error: 售后项目变了话, 项目们: [], 项目已变: true, 空话: 原.ok ? "" : 原.error });
    expect(await 沟通们()).toEqual([]);
  });
  it("同事的客户、我只读看得到：不写，不出售后钮和「去建项目」", async () => {
    const 他 = await 同事();
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 他 } });
    await 建项目("丢了", { ownerId: 他, creatorId: 他, result: "丢单", members: { create: { userId: 我, inviteStatus: "JOINED" } } });
    const 甲 = await 交付("甲", { ownerId: 他, creatorId: 他 });
    忘掉企业版范围();
    const 行 = await 待写行();
    for (const r of [await 写(行), await 点售后(行, 甲.id)]) {
      expect(r.ok).toBe(false);
      expect(r).not.toHaveProperty("售后");
      expect(r).not.toHaveProperty("建项目");
    }
    expect(await 沟通们()).toEqual([]);
  });
  it("要选联系人：选完仍是那个项目、仍是售后回访", async () => {
    const 甲 = await 交付("甲");
    await 交付("乙");
    await defaultClient.contact.updateMany({ where: { customerId: 客户 }, data: { isPrimary: false } });
    const 李 = await defaultClient.contact.create({ data: { customerId: 客户, name: "李工" } });
    const 行 = await 待写行();
    const 问 = await 点售后(行, 甲.id);
    expect(问).toMatchObject({ ok: false, 联系人: { 进程项目们: [] } });
    expect(问.ok ? 0 : 问.联系人?.项们.length).toBe(2);
    expect(await 沟通们()).toEqual([]);
    expect(await 点售后(行, 甲.id, 李.id)).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ afterSale: true, contactId: 李.id, projectNode: { projectId: 甲.id } }]);
  });
  it("有 1 个能记的在推项目（另有已交付）：和原来一样直接写，不带售后", async () => {
    await 交付("甲");
    const 乙 = await 建项目("乙");
    const r = await 写(await 待写行());
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("售后");
    expect(await 沟通们()).toMatchObject([{ afterSale: false, projectNode: { projectId: 乙.id } }]);
  });
  it("有 2 个能记的在推项目：回话和原来一字不变", async () => {
    await 交付("甲");
    await 建项目("乙");
    await 建项目("丙");
    const 行 = await 待写行();
    const r = await 写(行);
    expect(r).toEqual(await 以谁的身份(我, () => 挑客户写入(当前人(), 行, 客户)));
    expect(r).not.toHaveProperty("售后");
    expect(r).not.toHaveProperty("建项目");
  });
});
