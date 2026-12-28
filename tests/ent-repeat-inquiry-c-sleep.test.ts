/**
 * T-1468 出口 C（在负责人名下新建线索）撞上沉睡 / 即将回收客户：按沉睡规矩收回公海重新分，不看旧开关。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string }, 收回: null as null | { ok: false; error: string } | { ok: true; 项目: string[]; 原负责人: string } }));
// 收回默认走真的；个别用例让它收不回、或收回后没有可分的项目
vi.mock("@/app/(app)/customers/pool-actions", async (原) => {
  const m = await 原<typeof import("@/app/(app)/customers/pool-actions")>();
  return { ...m, 重复咨询收回公海: async (...a: Parameters<typeof m.重复咨询收回公海>) => mocks.收回 ?? m.重复咨询收回公海(...a) };
});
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
import { 出口C建线索, 出口C框数据 } from "@/app/(app)/customers/repeat-inquiry-actions";
import { 出口C沉睡预告话 } from "@/lib/enterprise/repeat-inquiry";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
// 固定在 2000 年：库里 createdAt 默认走真钟，固定时刻早于它，「撞号记录 24 小时内」这类判断才不会随跑的日子变
const 现在 = 952_308_000_000;
const 今天 = beijingDay(new Date(现在));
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
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
  mocks.收回 = null;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 号码 = "13800138000";
const 沟通 = () => ({ type: "PHONE", content: "客户又来问了价格和交期", occurredAt: new Date(现在).toISOString() });
const 当 = (u: 人) => { mocks.user = u; 忘掉企业版范围(); };
async function 交(我: 人, 渠道: string, 对接人: { 撞上的?: boolean; 名字?: string; 职务?: string } = { 撞上的: true }, 沟 = 沟通()) {
  当(我);
  const r = await 出口C建线索("手机号", 号码, 沟 as never, { 渠道, 对接人 });
  忘掉企业版范围();
  await 等通知推完();
  return r;
}
const 框of = async (我: 人) => { 当(我); const r = await 出口C框数据("手机号", 号码); 忘掉企业版范围(); return r; };
const 预告of = async (我: 人) => { const r = await 框of(我); if (!r.ok) throw new Error(r.error); return r.沉睡预告; };
const 项目数 = (customerId: string) => prisma.project.count({ where: { customerId } });
const 沟通们 = (customerId: string) => prisma.followUp.findMany({ where: { customerId } });

describe("T-1468 出口 C 遇沉睡客户（旧开关关着）", () => {
  it("沉睡收回并分给别人：不新建线索、原负责人分不到、双方收到通知；渠道、联系人、新对接人不丢", async () => {
    const x = await 现场();
    await 沉睡着();
    expect(await 预告of(x.市场)).toBe(出口C沉睡预告话);
    const r = await 交(x.市场, x.渠道.id, { 名字: "编的新人", 职务: "采购" });
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    const f = await 沟通们(x.客户.id);
    expect(f).toHaveLength(1);
    expect(f[0].content).toContain("渠道：展会");
    expect(f[0].content).toContain("联系人：编的新人（采购）");
    expect(f[0].content).toContain("客户又来问了价格和交期");
    expect(f[0].content).toMatch(/沟通方式：\S/);
    expect(f[0].content).toMatch(/发生时间：\d{4}-/);
    expect(await prisma.contact.findFirst({ where: { customerId: x.客户.id, name: "编的新人" } })).toMatchObject({ position: "采购", isPrimary: false });
    expect((await 通知们(x.负责人.id)).some((n) => n.title.includes("收回公海"))).toBe(true);
    expect((await 通知们(x.市场.id)).some((n) => n.title.includes("收回公海"))).toBe(true);
    expect(await prisma.entDupeHit.count({ where: { customerId: x.客户.id } })).toBeGreaterThan(0);
  });

  it("即将回收：同样收回", async () => {
    const x = await 现场();
    await 开三态(185); // 默认沉睡 90 天、待回收 180 天
    invalidateSettingsCache();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
  });

  it("没挑到人：留在公海等分配，沟通记上，话说清楚", async () => {
    const x = await 现场();
    await 沉睡着();
    await setSetting(自动分配不参与key, { [x.候选.id]: "禁止", [x.销管.id]: "禁止", [x.总管.id]: "禁止" });
    const r = await 交(x.市场, x.渠道.id);
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("留在公海等分配") });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.customerPool.findUnique({ where: { customerId: x.客户.id } })).not.toBeNull();
    expect((await 客户of(x.客户.id)).salesOwnerId).not.toBe(x.负责人.id);
    expect(await 沟通们(x.客户.id)).toHaveLength(1);
  });

  it("只有订单阶段项目：照建在负责人名下，沟通只一条，不预告", async () => {
    const x = await 现场({ 项目阶段: "订单" });
    await 沉睡着();
    expect(await 预告of(x.市场)).toBeUndefined();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).toMatchObject({ ok: true, 负责人: "小甲" });
    expect(r).not.toHaveProperty("没建");
    expect(await 项目数(x.客户.id)).toBe(2);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await 沟通们(x.客户.id)).toHaveLength(1);
  });

  it("订单阶段项目 + 线索项目（收回会被拦）：照建，不预告，沟通只一条", async () => {
    const x = await 现场({ 另有项目: true });
    await prisma.project.updateMany({ where: { customerId: x.客户.id, name: "编的项目乙" }, data: { phase: "订单" } });
    await 沉睡着();
    expect(await 预告of(x.市场)).toBeUndefined();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).not.toHaveProperty("没建");
    expect(await 项目数(x.客户.id)).toBe(3);
    expect(await 沟通们(x.客户.id)).toHaveLength(1);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id, title: { contains: "收回" } } })).toBe(0);
  });

  it("活跃、负责人能接：照旧建在负责人名下，不预告", async () => {
    const x = await 现场();
    await 活跃着();
    expect(await 预告of(x.市场)).toBeUndefined();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).not.toHaveProperty("没建");
    expect(await 项目数(x.客户.id)).toBe(2);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });

  it("负责人暂停参与分配：照旧交直属上级，不收回", async () => {
    const x = await 现场();
    await 沉睡着();
    await setSetting(自动分配不参与key, { [x.负责人.id]: "禁止" });
    expect(await 预告of(x.市场)).toBeUndefined();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).toMatchObject({ ok: true, 没建: true });
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
    expect(await 项目数(x.客户.id)).toBe(1);
  });

  it("框打开时活跃、提交时已沉睡：按提交那一刻办", async () => {
    const x = await 现场();
    await 活跃着();
    expect(await 预告of(x.市场)).toBeUndefined();
    await 沉睡着();
    expect(await 交(x.市场, x.渠道.id)).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("收回公海") });
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
  });

  it("框打开时沉睡、提交时已活跃：照建", async () => {
    const x = await 现场();
    await 沉睡着();
    expect(await 预告of(x.市场)).toBe(出口C沉睡预告话);
    await 活跃着();
    const r = await 交(x.市场, x.渠道.id);
    expect(r).not.toHaveProperty("没建");
    expect(await 项目数(x.客户.id)).toBe(2);
  });

  it("连点两次只办一次", async () => {
    const x = await 现场();
    await 沉睡着();
    const 同一份 = 沟通();
    await 交(x.市场, x.渠道.id, { 撞上的: true }, 同一份);
    当(x.市场);
    const r = await 出口C建线索("手机号", 号码, 同一份 as never, { 渠道: x.渠道.id, 对接人: { 撞上的: true } });
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已经提交过") });
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await 沟通们(x.客户.id)).toHaveLength(1);
  });

  const 确认卡点是 = async (x: Awaited<ReturnType<typeof 现场>>) => {
    忘掉企业版范围();
    await 以谁的身份(x.市场.id, () => 走重复咨询分支({ id: x.市场.id, name: x.市场.name }, x.客户.id, "测试"));
  };
  const 新人 = { 名字: "编的新人", 职务: "采购" };
  const 新沟通 = () => ({ ...沟通(), content: "这次另外问了包装和付款方式" });
  const 写了正文 = async (customerId: string) => (await 沟通们(customerId)).filter((f) => f.content.includes("这次另外问了包装和付款方式")).length;

  it("确认卡点过「是」又点这颗钮：不再收回、不建线索，这次填的补记到现有线索上，再交同样的只记一次", async () => {
    const x = await 现场();
    await 沉睡着();
    await 确认卡点是(x);
    const 这份 = 新沟通();
    const r = await 交(x.市场, x.渠道.id, 新人, 这份);
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: "这位客户刚分给小乙，这次内容已补记" });
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await 写了正文(x.客户.id)).toBe(1);
    const f = (await 沟通们(x.客户.id)).find((y) => y.content.includes("这次另外问了包装"))!;
    expect(f.content).toContain("联系人：编的新人（采购）");
    expect(f.content).toMatch(/沟通方式：\S/);
    expect(f.content).toMatch(/发生时间：\d{4}-/);
    expect(await prisma.followUpProject.findFirst({ where: { followUpId: f.id } })).toMatchObject({ projectId: x.项目.id });
    expect(await prisma.contact.count({ where: { customerId: x.客户.id, name: "编的新人" } })).toBe(1);
    const 再 = await 交(x.市场, x.渠道.id, 新人, { ...这份, content: "  这次另外问了包装和付款方式\n" });
    expect(再).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已经提交过") });
    expect(await 写了正文(x.客户.id)).toBe(1);
    // 补记通知接手人一条（不带原文、号码）；同样内容那次没多发
    const 补记通知 = async () => (await 通知们(x.候选.id)).filter((n) => n.title.includes("有补记"));
    expect(await 补记通知()).toHaveLength(1);
    const [n] = await 补记通知();
    expect(n.body).toContain(x.市场.name);
    expect(n.link).toBe(`/projects/${x.项目.id}`);
    expect(`${n.title}${n.body}`).not.toContain("包装和付款");
    expect(`${n.title}${n.body}`).not.toContain(号码);
    // 又换了内容、同一位新对接人：补记，对接人不重复建
    await 交(x.市场, x.渠道.id, 新人, { ...沟通(), content: "第三次问交期" });
    expect(await prisma.contact.count({ where: { customerId: x.客户.id, name: "编的新人" } })).toBe(1);
  });

  it("活跃客户确认卡点过「是」再走出口 C：照原流程建线索，填的正文和新对接人都在", async () => {
    const x = await 现场();
    await 活跃着();
    await 确认卡点是(x);
    const r = await 交(x.市场, x.渠道.id, 新人, 新沟通());
    expect(r).not.toHaveProperty("没建");
    expect(await 项目数(x.客户.id)).toBe(2);
    expect(await 写了正文(x.客户.id)).toBe(1);
    expect(await prisma.contact.count({ where: { customerId: x.客户.id, name: "编的新人" } })).toBe(1);
  });

  const 挂项目会失败 = async (做: () => Promise<void>) => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1468_fail BEFORE INSERT ON "FollowUpProject" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try { await 做(); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER t1468_fail`); }
  };

  it("沟通没写成（挂项目那步失败）：整条不留半截，回失败让表单留着字，叫找接手人补记；再点不重复收回", async () => {
    const x = await 现场();
    await 沉睡着();
    await 挂项目会失败(async () => {
      const r = await 交(x.市场, x.渠道.id);
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining(`沟通没写成，请留好内容，找${x.候选.name}或销售管理补记`) });
    });
    当(x.市场);
    const 再 = await 出口C建线索("手机号", 号码, 沟通() as never, { 渠道: x.渠道.id, 对接人: { 撞上的: true }, 负责人名: x.负责人.name });
    expect(再).toMatchObject({ ok: false });
    expect(await 沟通们(x.客户.id)).toHaveLength(0);
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect(await 项目数(x.客户.id)).toBe(1);
  });

  it("收回后留在公海、沟通没写成：没有接手人，叫找销售管理补记", async () => {
    const x = await 现场();
    await 沉睡着();
    mocks.收回 = { ok: true, 项目: [], 原负责人: x.负责人.id };
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1468_fail2 BEFORE INSERT ON "FollowUp" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try {
      const r = await 交(x.市场, x.渠道.id);
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("沟通没写成，请留好内容，找销售管理补记") });
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER t1468_fail2`);
    }
  });

  it("收回后没有可自动分配的线索项目：通知能分配的人", async () => {
    const x = await 现场();
    await 沉睡着();
    mocks.收回 = { ok: true, 项目: [], 原负责人: x.负责人.id };
    const r = await 交(x.市场, x.渠道.id);
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("没有可自动分配的线索项目") });
    for (const u of [x.销管, x.总管]) expect((await 通知们(u.id)).some((n) => n.title.includes("在公海等分配"))).toBe(true);
  });

  it("预告收回、实际没收回、要建外贸线又缺手机号：拦下，什么都没写", async () => {
    const x = await 现场();
    await prisma.entMember.update({ where: { userId: x.负责人.id }, data: { line: "外贸" } });
    await prisma.contact.updateMany({ where: { customerId: x.客户.id }, data: { phone: "", email: "a@buyer.test" } });
    await 沉睡着();
    await setSetting(规则.WhatsApp要手机号.key, true);
    invalidateSettingsCache();
    mocks.收回 = { ok: false, error: "收不回" };
    当(x.市场);
    const r = await 出口C建线索("邮箱", "a@buyer.test", { ...沟通(), type: "WHATSAPP", method: "WhatsApp" } as never, { 渠道: x.渠道.id, 对接人: { 撞上的: true } });
    expect(r).toMatchObject({ ok: false, 缺手机号: true });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await 沟通们(x.客户.id)).toHaveLength(0);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });

  const 时刻 = (分: number) => new Date(现在 - 分 * 60_000).toISOString();
  const 补记数 = async (userId: string) => (await 通知们(userId)).filter((n) => n.title.includes("有补记")).length;

  it("同正文换新对接人：补记 1 条、联系人多 1 位", async () => {
    const x = await 现场();
    await 沉睡着();
    const 沟 = 沟通();
    await 交(x.市场, x.渠道.id, { 撞上的: true }, 沟);
    const 前数 = await prisma.contact.count({ where: { customerId: x.客户.id } });
    expect(await 交(x.市场, x.渠道.id, 新人, 沟)).toMatchObject({ ok: true, 提示: expect.stringContaining("已补记") });
    expect(await prisma.contact.count({ where: { customerId: x.客户.id } })).toBe(前数 + 1);
    expect(await 沟通们(x.客户.id)).toHaveLength(2);
  });

  it("同正文换渠道、方式、时间各补记 1 条；全同只记一次、不通知", async () => {
    const x = await 现场();
    const 渠二 = await prisma.channel.create({ data: { name: "官网", channelOwnerId: x.市场.id } });
    await 沉睡着();
    const 原 = { ...沟通(), occurredAt: 时刻(30) };
    await 交(x.市场, x.渠道.id, { 撞上的: true }, 原);
    const 换 = [[渠二.id, 原], [x.渠道.id, { ...原, type: "WECHAT" }], [x.渠道.id, { ...原, occurredAt: 时刻(20) }]] as const;
    let n = 1;
    for (const [渠, 沟] of 换) {
      expect(await 交(x.市场, 渠, { 撞上的: true }, 沟)).toMatchObject({ ok: true, 提示: expect.stringContaining("已补记") });
      expect(await 沟通们(x.客户.id)).toHaveLength(++n);
    }
    const 通知数 = await 补记数(x.候选.id);
    for (const [渠, 沟] of [[x.渠道.id, 原], ...换] as const) {
      expect(await 交(x.市场, 渠, { 撞上的: true }, 沟)).toMatchObject({ ok: true, 提示: expect.stringContaining("已经提交过") });
    }
    expect(await 沟通们(x.客户.id)).toHaveLength(n);
    expect(await 补记数(x.候选.id)).toBe(通知数);
  });

  it("沟通没写成后重新查重再交：走补记，不多建线索、不多分配、对接人不重复建", async () => {
    const x = await 现场();
    await 沉睡着();
    const 沟 = 沟通();
    await 挂项目会失败(async () => { expect(await 交(x.市场, x.渠道.id, 新人, 沟)).toMatchObject({ ok: false }); });
    当(x.市场);
    const r = await 出口C建线索("手机号", 号码, 沟 as never, { 渠道: x.渠道.id, 对接人: 新人, 负责人名: x.候选.name });
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已补记") });
    expect(await 项目数(x.客户.id)).toBe(1);
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect(await 沟通们(x.客户.id)).toHaveLength(1);
    expect(await prisma.followUpProject.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect(await prisma.contact.count({ where: { customerId: x.客户.id, name: "编的新人" } })).toBe(1);
  });

  it("确认卡点「是」但沟通没写成：回失败（卡上按出错显示），不当办好", async () => {
    const x = await 现场();
    await 沉睡着();
    const h = await prisma.entDupeHit.create({ data: { userId: x.市场.id, customerId: x.客户.id, keyType: "手机号", keyValue: 号码, entry: "查重" } as never });
    当(x.市场);
    await 挂项目会失败(async () => {
      const r = await 以谁的身份(x.市场.id, () => 确认重复咨询(h.id, true));
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("沟通没写成") });
    });
  });

  it("补记时接手人已停用：改通知上级 / 系统管理员", async () => {
    const x = await 现场();
    await 沉睡着();
    await 交(x.市场, x.渠道.id);
    await prisma.user.update({ where: { id: x.候选.id }, data: { active: false } });
    忘掉企业版范围();
    await 交(x.市场, x.渠道.id, { 撞上的: true }, 新沟通());
    expect(await 补记数(x.总管.id)).toBe(1);
    expect(await 补记数(x.候选.id)).toBe(0);
  });
});
