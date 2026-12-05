/**
 * E-850 重复咨询 v1 · 没有确认卡的入口（首页 AI、新建线索、手工建档）撞号后自动走三支：
 * 活跃 → 沟通推到负责人名下 + 二选一待办（不建客户、不发组员邀请）；沉睡 → 收回公海再自动分配；回退开关关掉 → 回旧「同号再次录入 + 组员邀请」。
 * 点过确认卡「否」的放行；放行后同一号码 30 天内第二次新建拦下转审批（手工建档也拦，号码加空格 / +86 一样）。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 入口走v1key } from "@/lib/enterprise/repeat-inquiry-v1";
import { 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { AI建档查重 } from "@/lib/enterprise/ai-lead-dedupe";

const 号码 = "13800138000";
const 好号 = () => {
  const r = 验号码("手机号", 号码);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
const 今天 = beijingDay(new Date());
const 那天 = (n: number) => new Date(`${加天(今天, -n)}T00:00:00+08:00`);
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -起算前) }, 三态: { ...默认三态规则, 开: true } });

async function 人(id: string, name: string, bizRole: string, managerId?: string, line: string | null = "内贸") {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}
async function 现场(建于: number = 400) {
  const 总 = await 人("dir1", "总管", "director", undefined, null);
  const 销管 = await 人("smgr1", "销管", "sales_mgr", 总.id);
  const 负责人 = await 人("owner1", "小甲", "sales", 销管.id);
  const 候选 = await 人("cand1", "小乙", "sales", 销管.id);
  const 市场 = await 人("mkt1", "小丙", "channel_ops", undefined, null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 渠道.id, createdAt: 那天(建于), contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 那天(建于) } } } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(建于), updatedAt: 那天(建于) } });
  return { 总, 销管, 负责人, 候选, 市场, 渠道, 客户, 项目 };
}
function 作为<R>(u: { id: string; name: string; role: string; email: string }, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}
const 向导输入 = (x: Awaited<ReturnType<typeof 现场>>, 号 = 号码) => ({
  客户: { name: "再建一次", phone: 号, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: x.市场.id, channelId: x.渠道.id, referrerCustomerId: null },
  联系人: { name: "编的联系人", position: "", phone: 号 },
  项目: { name: "再来一期", amount: 0, currency: "CNY", ownerId: x.市场.id, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "电话又聊了需求", occurredAt: "2026-11-02 10:00", 节点: "潜客培育", 明确回复: false },
}) as unknown as 建档向导输入;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("没有确认卡的入口撞活跃客户：走活跃支", () => {
  it("新建线索（建档向导）：不新建、不发组员邀请，沟通推给负责人 + 一条二选一待办，材料带全", async () => {
    const x = await 现场();
    await 开三态(25); invalidateSettingsCache();
    const r = await 作为(x.市场, () => 建档向导(向导输入(x)));
    await 等通知推完();
    expect(r).toMatchObject({ ok: false, 同号协同: true });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.project.count()).toBe(1);
    expect(await prisma.entRepeatTodo.findFirstOrThrow()).toMatchObject({ ownerId: x.负责人.id, triggerUserId: x.市场.id, status: "待选" });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.ownerId).toBe(x.负责人.id);
    expect(f.content).toContain("来源：重复咨询");
    expect(f.content).toContain("渠道：展会");
    expect(f.content).toContain("电话又聊了需求");
    expect(await prisma.projectMember.count({ where: { userId: x.市场.id } })).toBe(0);
  });
  it("首页 AI（AI建档查重）：同样走活跃支，待办给负责人", async () => {
    const x = await 现场();
    await 开三态(25); invalidateSettingsCache();
    await 作为(x.候选, () => AI建档查重([{ 类型: "手机号", 值: 好号().值, 键: 好号().键 }], x.候选, { 入口: "AI建档", 来源: "朋友介绍", 内容: "卡上写的情况" }));
    await 等通知推完();
    expect(await prisma.entRepeatTodo.findFirstOrThrow()).toMatchObject({ ownerId: x.负责人.id, triggerUserId: x.候选.id });
    expect((await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } })).content).toContain("卡上写的情况");
  });
  it("手工建档（saveCustomer）：同样走活跃支，不新建客户", async () => {
    const x = await 现场();
    await 开三态(25); invalidateSettingsCache();
    const r = await 作为(x.市场, () => saveCustomer({ name: "再建一次", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: "这次备注", salesOwnerId: x.市场.id, channelId: x.渠道.id, referrerCustomerId: null, 企业资料: { bizLine: "内贸" }, 企业号码: { 类型: "手机号", 值: 号码 } } as never));
    expect(r).toMatchObject({ ok: false, 同号协同: true });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.entRepeatTodo.count({ where: { ownerId: x.负责人.id, status: "待选" } })).toBe(1);
  });
});

describe("沉睡客户、回退开关、点过「否」", () => {
  it("沉睡：入口撞号当场收回公海并自动分给别人（触发人不占优先）", async () => {
    const x = await 现场();
    await 开三态(95); invalidateSettingsCache();
    await 作为(x.市场, () => 建档向导(向导输入(x)));
    await 等通知推完();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: x.客户.id } })).salesOwnerId).not.toBe(x.负责人.id);
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "重复咨询触发自动收回公海" } } })).toBe(1);
  });
  it("回退开关 enterprise.repeat_inquiry.entry_v1 = false：回旧路径（记录写进现有项目 + 组员邀请），不建待办", async () => {
    const x = await 现场();
    await setSetting(入口走v1key, false);
    invalidateSettingsCache();
    const r = await 作为(x.市场, () => 建档向导(向导输入(x)));
    expect(r).toMatchObject({ ok: false, 同号协同: true });
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    expect(await prisma.projectMember.count({ where: { userId: x.市场.id, inviteStatus: "INVITED" } })).toBe(1);
  });
  it("客户没有任何在推项目：入口不回「走」把录入吞掉，落回旧路径照记（沟通写进客户、不丢）", async () => {
    const x = await 现场();
    await prisma.project.update({ where: { id: x.项目.id }, data: { result: "失败" } });
    await 开三态(25); invalidateSettingsCache();
    await 作为(x.市场, () => 建档向导(向导输入(x)));
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBeGreaterThan(0);
  });
});

describe("点过「否」后同号 30 天内第二次新建", () => {
  it("手工建档（saveCustomer）也拦：号码加空格 / +86 一样；转直属上级审批，不新建", async () => {
    const x = await 现场(5);
    await prisma.entDupeHit.create({ data: { userId: x.候选.id, keyType: "手机号", keyValue: 号码, customerId: x.客户.id, repeatChoice: "填理由新建", repeatReason: "不是同一家" } });
    const r = await 作为(x.候选, () => saveCustomer({ name: "又建一次", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: x.候选.id, channelId: x.渠道.id, referrerCustomerId: null, 企业资料: { bizLine: "内贸" }, 企业号码: { 类型: "手机号", 值: "+86 138 0013 8000" } } as never));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("第二次新建") });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.entRepeatCreateGate.findFirstOrThrow()).toMatchObject({ userId: x.候选.id, numberValue: 号码, approverId: x.销管.id, status: "待审批" });
  });
  it("换了号码不放行：点「否」的是 A 号，用 B 号撞同一客户照旧被拦", async () => {
    const x = await 现场(400);
    await prisma.customer.update({ where: { id: x.客户.id }, data: { phone: "" } });
    await prisma.contact.create({ data: { customerId: x.客户.id, name: "", phone: "13900139000", isPrimary: false } });
    await prisma.entDupeHit.create({ data: { userId: x.候选.id, keyType: "手机号", keyValue: 号码, customerId: x.客户.id, repeatChoice: "填理由新建", repeatReason: "编的" } });
    const r = await 作为(x.候选, () => saveCustomer({ name: "换号再建", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: x.候选.id, channelId: x.渠道.id, referrerCustomerId: null, 企业资料: { bizLine: "内贸" }, 企业号码: { 类型: "手机号", 值: "13900139000" } } as never));
    expect(r.ok).toBe(false);
    expect(await prisma.customer.count()).toBe(1);
  });
});
