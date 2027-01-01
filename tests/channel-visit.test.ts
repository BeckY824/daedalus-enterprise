/**
 * T-1629 丁：老客户再来访时记渠道和当时的渠道负责人。数据全是编造的。
 */
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 走重复咨询分支, 规整材料 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 沉睡支算名额key, 沉睡收回原因 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询收回后分配 } from "@/app/(app)/leads/assign-actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 读重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 选待办, 审二次新建申请 } from "@/app/(app)/projects/attach/repeat-actions";
import { 活跃支重复咨询, 提二次新建审批 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";

const 钟 = new Date(1_700_020_000_000); // 注入的固定时钟（北京白天）
const 今天 = beijingDay(钟);
const 前 = (n: number) => 加天(今天, -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);
/** 开三态；起算日在几天前（今天 = 第 n 天：默认 90 天沉睡） */
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(起算前) }, 三态: { ...默认三态规则, 开: true } });

type 人 = { id: string; name: string; email: string; role: string };
async function 造人(id: string, name: string, bizRole: string, line: string | null = "内贸"): Promise<人> {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}

/** 一位客户（400 天前建）+ 一条线索项目，都在 负责人 名下；候选两位销售、一位市场（录入人）、一位销售管理、一位总管理 */
async function 现场(opt: { 项目阶段?: string; 另有项目?: boolean } = {}) {
  const 负责人 = await 造人("owner1", "小甲", "sales");
  const 候选 = await 造人("cand1", "小乙", "sales");
  const 市场 = await 造人("mkt1", "小丙", "channel_ops", null);
  const 销管 = await 造人("smgr1", "小戊", "sales_mgr");
  const 总管 = await 造人("dir1", "小己", "director", null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 渠道.id, createdAt: 那天(400), contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 那天(400) } } } });
  const 项目 = await prisma.project.create({
    data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: opt.项目阶段 ?? "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(400), updatedAt: 那天(400) },
  });
  if (opt.另有项目) {
    await prisma.project.create({ data: { name: "编的项目乙", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(401), updatedAt: 那天(401) } });
  }
  return { 负责人, 候选, 市场, 销管, 总管, 渠道, 客户, 项目 };
}
const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 客户of = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId } });
const 沉睡着 = async () => { await 开三态(95); invalidateSettingsCache(); };
const 活跃着 = async () => { await 开三态(25); invalidateSettingsCache(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 钟 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 号码 = "13800138000";
const 走 = async (我: 人, 客户Id: string) => {
  忘掉企业版范围();
  const r = await 以谁的身份(我.id, () => 走重复咨询分支({ id: 我.id, name: 我.name }, 客户Id, "测试"));
  忘掉企业版范围();
  await 等通知推完();
  return r;
};
const 问 = async (我: 人, 客户Id: string, 渠道: string | null = "展会", 现在 = 钟) => {
  忘掉企业版范围();
  const r = await 以谁的身份(我.id, () => 走重复咨询分支({ id: 我.id, name: 我.name }, 客户Id, "测试", 现在, { 渠道 }));
  忘掉企业版范围();
  await 等通知推完();
  return r;
};
const 来访们 = () => prisma.entChannelVisit.findMany({ orderBy: { at: "asc" } });

describe("记来访", () => {
  it("沉睡客户再来、收回成功：一行，状态沉睡，带进公海留痕和当时的渠道负责人", async () => {
    const x = await 现场();
    await 沉睡着();
    await 问(x.市场, x.客户.id);
    const 痕 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: x.客户.id, kind: "pool-release" } });
    const 行 = await 来访们();
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ customerId: x.客户.id, projectId: x.项目.id, channelId: x.渠道.id, channelOwnerId: x.市场.id, byUserId: x.市场.id, entry: "测试", state: "沉睡", stuck: false, releaseLogId: 痕.id, at: 钟 });
    expect(行[0].followUpId).toBeTruthy();
  });

  it("有没结束的订单：客户算活跃，一行，不记 stuck", async () => {
    const x = await 现场({ 项目阶段: "订单" });
    await 沉睡着();
    await 问(x.市场, x.客户.id);
    expect(await 来访们()).toMatchObject([{ state: "活跃", stuck: false, releaseLogId: null }]);
  });

  it("活跃客户又来问：一行，状态活跃；渠道换负责人后旧行不变；连点两次只有一行", async () => {
    const x = await 现场();
    await 活跃着();
    await 问(x.市场, x.客户.id);
    await prisma.channel.update({ where: { id: x.渠道.id }, data: { channelOwnerId: x.销管.id } });
    await 问(x.市场, x.客户.id, "展会", new Date(钟.getTime() + 1000));
    expect(await 来访们()).toMatchObject([{ state: "活跃", stuck: false, channelOwnerId: x.市场.id }]);
  });

  it("沉睡收回成功后马上又交一次：仍只有一行", async () => {
    const x = await 现场();
    await 沉睡着();
    await 问(x.市场, x.客户.id);
    await 问(x.市场, x.客户.id, "展会", new Date(钟.getTime() + 1000));
    expect(await 来访们()).toHaveLength(1);
  });

  it("没填渠道、认不出的渠道：不记", async () => {
    const x = await 现场();
    await 活跃着();
    await 问(x.市场, x.客户.id, null);
    await 问(x.市场, x.客户.id, "没有这个渠道", new Date(钟.getTime() + 20 * 60_000));
    expect(await 来访们()).toHaveLength(0);
    expect(await prisma.entRepeatEntry.count()).toBeGreaterThan(0);
  });

  it("没装渠道包：不记，主流程照常成", async () => {
    const x = await 现场();
    await 活跃着();
    vi.stubEnv("CRM_PACKS_OFF", "渠道");
    const r = await 问(x.市场, x.客户.id);
    expect(r.已推).toBe(true);
    expect(await prisma.entRepeatEntry.count()).toBe(1);
    expect(await 来访们()).toHaveLength(0);
  });
});

describe("记来访：没推给负责人的几条路", () => {
  const 走 = (我: 人, id: string) => 走重复咨询分支({ id: 我.id, name: 我.name }, id, "手工建档", new Date(), { 渠道: "展会" });

  it("录入人自己就是负责人：记一条，负责人是渠道当时的负责人", async () => {
    const f = await 现场();
    await 活跃着();
    await 走(f.负责人, f.客户.id);
    const 行 = await prisma.entChannelVisit.findMany();
    expect(行.map((x) => [x.byUserId, x.channelOwnerId])).toEqual([[f.负责人.id, f.市场.id]]);
  });

  it("负责人停用、转上级手动指定：记一条；马上再交不多记", async () => {
    const f = await 现场();
    await 活跃着();
    await prisma.user.update({ where: { id: f.负责人.id }, data: { active: false } });
    await 走(f.市场, f.客户.id);
    await 走(f.市场, f.客户.id);
    expect(await prisma.entChannelVisit.count()).toBe(1);
  });
});

describe("记来访：手工建档撞到自己的客户", () => {
  it("录入人自己就是负责人：同号再次录入记一条", async () => {
    const f = await 现场();
    await 活跃着();
    await prisma.contact.create({ data: { name: "编的人", phone: "13800000001", customerId: f.客户.id } });
    const 号 = 验号码("手机号", "13800000001");
    if (!号.ok) throw new Error(号.提示);
    await 同号再次录入(f.负责人, 号, { 入口: "手工建档", 渠道id: f.渠道.id });
    expect(await prisma.entChannelVisit.count({ where: { byUserId: f.负责人.id } })).toBe(1);
  });
});

describe("记来访：手工建档撞到别人的客户", () => {
  const 撞 = async (opt: { 带渠道?: boolean; 删项目?: boolean; 批准?: boolean } = {}) => {
    const f = await 现场();
    await 活跃着();
    if (opt.删项目) await prisma.project.deleteMany({ where: { customerId: f.客户.id } });
    await prisma.contact.create({ data: { name: "编的人", phone: "13800000001", customerId: f.客户.id } });
    const 号 = 验号码("手机号", "13800000001");
    if (!号.ok) throw new Error(号.提示);
    if (opt.批准) await prisma.entRepeatCreateGate.create({ data: { numberValue: 号.值, userId: f.市场.id, status: "已批准", prevAt: 钟, decidedAt: 钟 } });
    const r = await 以谁的身份(f.市场.id, () => 同号再次录入(f.市场, 号, { 入口: "手工建档", 渠道id: opt.带渠道 === false ? undefined : f.渠道.id }));
    await 等通知推完();
    return { f, r, 行: await 来访们() };
  };

  it("有在职负责人、没有在推项目、带渠道：一条；马上再交不多记", async () => {
    const { f, r, 行 } = await 撞({ 删项目: true });
    expect(r).toMatchObject({ 走: true, 项目id: null });
    expect(行.map((x) => [x.byUserId, x.channelOwnerId, x.projectId, x.stuck])).toEqual([[f.市场.id, f.市场.id, null, false]]);
    const 号 = 验号码("手机号", "13800000001");
    if (!号.ok) throw new Error(号.提示);
    await 以谁的身份(f.市场.id, () => 同号再次录入(f.市场, 号, { 入口: "手工建档", 渠道id: f.渠道.id }));
    expect(await 来访们()).toHaveLength(1);
  });

  it("同上但没填渠道：不记", async () => {
    const { r, 行 } = await 撞({ 删项目: true, 带渠道: false });
    expect(r).toMatchObject({ 走: true });
    expect(行).toHaveLength(0);
  });

  it("客户已经在公海，另一渠道再带来：不走协同，来访记「公海」；重复咨询入口也一样", async () => {
    const f = await 现场();
    await 活跃着();
    const 另 = await prisma.channel.create({ data: { name: "另一展会", channelOwnerId: f.总管.id } });
    await prisma.contact.create({ data: { name: "编的人", phone: "13800000001", customerId: f.客户.id } });
    await prisma.customerPool.create({ data: { customerId: f.客户.id, reason: "手动", userId: f.负责人.id } });
    const 号 = 验号码("手机号", "13800000001");
    if (!号.ok) throw new Error(号.提示);
    const r = await 以谁的身份(f.市场.id, () => 同号再次录入(f.市场, 号, { 入口: "手工建档", 渠道id: 另.id }));
    expect(r).toMatchObject({ 走: false, 原因: "在公海" });
    const 记 = [["公海", f.总管.id, false]];
    expect((await 来访们()).map((x) => [x.state, x.channelOwnerId, x.stuck])).toEqual(记);
    await prisma.entChannelVisit.deleteMany();
    const 走 = await 以谁的身份(f.市场.id, () => 走重复咨询分支(f.市场, f.客户.id, "手工建档", 钟, 规整材料({ 渠道: 另.name })));
    expect(走).toMatchObject({ 走了: "公海支" });
    expect((await 来访们()).map((x) => [x.state, x.channelOwnerId, x.stuck])).toEqual(记);
  });

  it("二次新建已批准：老客户上不记来访", async () => {
    const { r, 行 } = await 撞({ 删项目: true, 批准: true });
    expect(r).toMatchObject({ 走: false, 原因: "二次新建已批准" });
    expect(行).toHaveLength(0);
  });
});
