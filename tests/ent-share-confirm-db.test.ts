/**
 * 1213A-H10 共享确认：真入口 给客户建项目 → 待确认 → 同意 / 拒绝 / 钟（90 分钟提醒、24 小时作废）全流程。
 * 钟用固定毫秒数注入：基准 = 周六 10:00 / 21:00（北京），不依赖今天是星期几；待确认行的申请时刻直接改成基准。
 * 角色：D 总管理（系统管理员）、M 销售管理（A 的直属上级）、A 销售（客户负责人）、C 销售（旁人）、N 销售（没有上级）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 同意, 拒绝, 钟上共享确认, 我要处理的待确认, 项目待确认页, 确认人们, 抄送上级们 } from "@/lib/enterprise/share-confirm";
import { 读组织于 } from "@/lib/enterprise/org";
import { 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 共享确认通知种类, 拒绝要写理由话 } from "@/lib/enterprise/share-confirm-core";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 北京日期 } from "./helpers/beijing-date";

const 分 = 60_000;
const 时 = 60 * 分;
/** 周六 10:00 北京（毫秒 0 = 周四 08:00 北京；+2 天 + 2 小时） */
const 周六十点 = 2 * 24 * 时 + 2 * 时;
/** 周六 21:00 北京 */
const 周六二十一点 = 2 * 24 * 时 + 13 * 时;
const 在 = (基: number, 加: number) => new Date(基 + 加);

const 人 = { D: "sc_dir", M: "sc_mgr", A: "sc_owner", C: "sc_other", N: "sc_alone" };
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${序}`, phone: `1380000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
const 建 = (我: string, customerId: string) => 以谁的身份(我, () => 给客户建项目({
  customerId,
  项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
}));
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开关 = async (开: boolean) => { await setSetting(规则.共享确认.key, 开); 重算(); };
/** 藏着的行（看待确认才看得到） */
const 行 = (projectId: string) => 看待确认(() => prisma.entShareConfirm.findUniqueOrThrow({ where: { projectId } }));
const 改申请于 = (projectId: string, t: Date) => 看待确认(() => prisma.entShareConfirm.update({ where: { projectId }, data: { createdAt: t } }));
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 共享确认通知种类 }, orderBy: { createdAt: "asc" } });
const 审计 = (action: string) => prisma.auditLog.findMany({ where: { action } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  设公司自定日([]);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const id of Object.values(人)) await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: id === 人.D ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.createMany({
    data: [
      { userId: 人.D, bizRole: "director" },
      { userId: 人.M, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.A, bizRole: "sales", line: "内贸", managerId: 人.M },
      { userId: 人.C, bizRole: "sales", line: "内贸" },
      { userId: 人.N, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting(规则.按组织看客户.key, true);
  await 开关(true);
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 重算(); });

/** M（A 的直属上级）在 A 的客户下建项目 → 待确认 */
async function 申请(客户负责人 = 人.A, 创建 = 人.M) {
  当(创建);
  const cid = await 客(客户负责人);
  const r = await 建(创建, cid);
  if (!r.ok) throw new Error(`没建成：${r.error}`);
  return { cid, pid: r.projectId, r };
}

describe("开关关着：逐字不变", () => {
  it("别人客户下自建项目直接成立，没有待确认行、没有通知、没有日志", async () => {
    await 开关(false);
    const { cid, pid, r } = await 申请();
    expect("待确认" in r && r.待确认).toBeFalsy();
    expect(await prisma.project.count({ where: { id: pid } })).toBe(1);
    expect(await prisma.entShareConfirm.count()).toBe(0);
    expect(await 通知们(人.A)).toHaveLength(0);
    expect(await 审计("share-confirm-ask")).toHaveLength(0);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: cid } })).lastFollowAt).not.toBeNull();
  });
});

describe("申请：项目与首条沟通藏起来、不算数、客户负责人收到通知", () => {
  it("别人客户下自建 → 待确认：不算项目数、不进统计、不更新客户最近跟进", async () => {
    const { cid, pid, r } = await 申请();
    expect(r.ok && r.待确认).toBe(true);
    expect(r.ok && r.提示).toContain("待");
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(0);
    expect(await 看全未删项目数(cid)).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: cid } })).toBe(0);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: cid } })).lastFollowAt).toBeNull();
    const 藏 = await 看待确认(() => prisma.project.findUniqueOrThrow({ where: { id: pid } }));
    expect(藏.deletedAt).not.toBeNull();
    expect((await 行(pid)).state).toBe("待确认");
    expect(await 通知们(人.A)).toHaveLength(1);
    const 日志 = await 审计("share-confirm-ask");
    expect(日志).toHaveLength(1);
    expect(日志[0].summary).toContain("待");
  });
  it("看已删（回收站、历史里的已删项目）也看不到它：不当成被删的项目露出", async () => {
    const { cid, pid } = await 申请();
    expect(await 看已删(() => prisma.project.findMany({ where: { customerId: cid } }))).toHaveLength(0);
    expect(await 看已删(() => prisma.followUp.findMany({ where: { customerId: cid } }))).toHaveLength(0);
    expect(await 看待确认(() => prisma.project.findMany({ where: { customerId: cid } }))).toHaveLength(1);
    expect(pid).toBeTruthy();
  });
  it("客户负责人自己建 → 不走待确认", async () => {
    当(人.A);
    const cid = await 客(人.A);
    const r = await 建(人.A, cid);
    expect(r.ok && !r.待确认).toBe(true);
    expect(await prisma.entShareConfirm.count()).toBe(0);
  });
});

describe("同意 / 拒绝", () => {
  it("客户负责人同意：项目与沟通回来、客户最近跟进补上、记日志、通知建的人；同一条只能处理一次", async () => {
    const { cid, pid } = await 申请();
    const r = await 同意({ id: 人.A, name: 人.A }, pid, 在(周六十点, 0));
    expect(r).toEqual({ ok: true });
    expect(await prisma.project.count({ where: { customerId: cid } })).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: cid } })).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: cid } })).lastFollowAt).not.toBeNull();
    expect((await 行(pid)).state).toBe("已同意");
    expect(await 审计("share-confirm-approve")).toHaveLength(1);
    expect((await 通知们(人.M)).some((n) => n.title.includes("正式成立"))).toBe(true);
    expect(await 同意({ id: 人.A, name: 人.A }, pid)).toMatchObject({ ok: false });
    expect(await 拒绝({ id: 人.A, name: 人.A }, pid, "x")).toMatchObject({ ok: false });
  });
  it("旁人（销售 C）不能处理；系统管理员能代处理；直属上级 M（客户负责人在职）不放", async () => {
    const { pid } = await 申请();
    expect(await 同意({ id: 人.C, name: 人.C }, pid)).toMatchObject({ ok: false });
    expect(await 同意({ id: 人.M, name: 人.M }, pid)).toMatchObject({ ok: false });
    expect((await 行(pid)).state).toBe("待确认");
    expect(await 同意({ id: 人.D, name: 人.D }, pid)).toEqual({ ok: true });
  });
  it("拒绝必须写理由（服务端）：空 / 空白 / 超长都不行，仍待确认；写了理由 → 作废、日志含理由、通知含理由", async () => {
    const { pid } = await 申请();
    for (const 理由 of ["", "   ", "字".repeat(201)]) expect(await 拒绝({ id: 人.A, name: 人.A }, pid, 理由)).toMatchObject({ ok: false });
    expect((await 拒绝({ id: 人.A, name: 人.A }, pid, "")) as { error: string }).toMatchObject({ error: 拒绝要写理由话 });
    expect((await 行(pid)).state).toBe("待确认");
    expect(await 拒绝({ id: 人.A, name: 人.A }, pid, "这位联系人不方便给")).toEqual({ ok: true });
    const r = await 行(pid);
    expect(r).toMatchObject({ state: "已拒绝", reason: "这位联系人不方便给", decidedById: 人.A });
    expect(await prisma.project.count({ where: { id: pid } })).toBe(0);
    expect((await 审计("share-confirm-reject"))[0].summary).toContain("这位联系人不方便给");
    expect((await 通知们(人.M)).some((n) => (n.body ?? "").includes("这位联系人不方便给"))).toBe(true);
  });
});

// P-转-63
describe("钟：90 分钟提醒一次（双方 + 客户负责人的直属上级）、24 小时作废；周末照常", () => {
  it("89 分不提醒；满 90 分提醒 A、建的人 M、A 的直属上级（M 同一人去重）；再扫不重复；24 小时作废并通知双方", async () => {
    const { pid } = await 申请();
    await 改申请于(pid, 在(周六十点, 0)); // 周六：周末照常走
    expect(await 钟上共享确认(在(周六十点, 89 * 分))).toMatchObject({ 提醒: 0, 作废: 0 });
    expect(await 钟上共享确认(在(周六十点, 90 * 分))).toMatchObject({ 提醒: 1 });
    expect((await 通知们(人.A)).filter((n) => n.title.includes("已满 90 分钟"))).toHaveLength(1);
    expect((await 通知们(人.M)).filter((n) => n.title.includes("已满 90 分钟"))).toHaveLength(1);
    expect(await 钟上共享确认(在(周六十点, 91 * 分))).toMatchObject({ 提醒: 0 });
    expect(await 钟上共享确认(在(周六十点, 24 * 时 - 分))).toMatchObject({ 作废: 0 });
    expect(await 钟上共享确认(在(周六十点, 24 * 时))).toMatchObject({ 作废: 1 });
    expect((await 行(pid)).state).toBe("已作废");
    expect(await prisma.project.count({ where: { id: pid } })).toBe(0);
    expect((await 审计("share-confirm-expire"))).toHaveLength(1);
    expect((await 通知们(人.A)).some((n) => n.title.includes("已自动作废"))).toBe(true);
    expect((await 通知们(人.M)).some((n) => n.title.includes("已自动作废"))).toBe(true);
    expect(await 钟上共享确认(在(周六十点, 25 * 时))).toMatchObject({ 提醒: 0, 作废: 0 });
  });
  it("90 分钟抄送的上级：客户负责人有直属上级抄他；没有上级转系统管理员（确认人本人不重复抄）", async () => {
    const org = await 读组织于(prisma);
    expect(抄送上级们(org, 人.A, [人.A])).toEqual([人.M]);
    expect(抄送上级们(org, 人.N, [人.N])).toEqual([人.D]);
  });
  it("夜里满 90 分不发提醒（留到早上），早上第一遍补发；夜里到 24 小时照样作废", async () => {
    const { pid } = await 申请();
    await 改申请于(pid, 在(周六二十一点, 0)); // 21:00 申请，22:30 满 90 分正好在夜里
    expect(await 钟上共享确认(在(周六二十一点, 90 * 分))).toMatchObject({ 提醒: 0, 夜里留到早上: 1 });
    expect((await 通知们(人.A)).filter((n) => n.title.includes("已满 90 分钟"))).toHaveLength(0);
    expect(await 钟上共享确认(在(周六二十一点, 11 * 时 + 40 * 分))).toMatchObject({ 提醒: 1 }); // 次日 08:40
    expect((await 行(pid)).remindedAt).not.toBeNull();
  });
  it("开关关着，已有的待确认项照样走完：能同意、钟照样作废", async () => {
    const { pid } = await 申请();
    await 开关(false);
    expect((await 我要处理的待确认({ id: 人.A, name: 人.A }, 在(周六十点, 0)))).toHaveLength(1);
    await 改申请于(pid, 在(周六十点, 0));
    expect(await 钟上共享确认(在(周六十点, 24 * 时))).toMatchObject({ 作废: 1 });
  });
});

describe("确认人 / 首页待办 / 项目页精简页", () => {
  it("首页待办只给确认人；建的人在项目页看到「待谁确认」、确认人能点；旁人什么都看不到", async () => {
    const { pid } = await 申请();
    const 现在 = 在(周六十点, 0);
    expect(await 我要处理的待确认({ id: 人.A, name: 人.A }, 现在)).toHaveLength(1);
    expect(await 我要处理的待确认({ id: 人.M, name: 人.M }, 现在)).toHaveLength(0);
    expect(await 我要处理的待确认({ id: 人.C, name: 人.C }, 现在)).toHaveLength(0);
    expect(await 项目待确认页({ id: 人.M, name: 人.M }, pid, 现在)).toMatchObject({ 能处理: false, 行: { 确认人名: 人.A, 状态: "待确认" } });
    expect(await 项目待确认页({ id: 人.A, name: 人.A }, pid, 现在)).toMatchObject({ 能处理: true });
    expect(await 项目待确认页({ id: 人.C, name: 人.C }, pid, 现在)).toBeNull();
    await 同意({ id: 人.A, name: 人.A }, pid, 现在);
    expect(await 项目待确认页({ id: 人.A, name: 人.A }, pid, 现在)).toBeNull(); // 已同意走普通项目页
  });
  it("客户负责人停用 → 确认转给他的直属上级；客户换了负责人 → 确认人跟着客户走（不存快照）", async () => {
    const { cid, pid } = await 申请();
    await prisma.user.update({ where: { id: 人.A }, data: { active: false } });
    重算();
    expect(确认人们(await 读组织于(prisma), 人.A, 人.C)).toEqual([人.M]);
    // 这条是 M 自己建的：不落在他头上，转系统管理员（自己不能批自己建的）
    expect(await 我要处理的待确认({ id: 人.M, name: 人.M })).toHaveLength(0);
    expect(await 我要处理的待确认({ id: 人.D, name: 人.D })).toHaveLength(1);
    await prisma.user.update({ where: { id: 人.A }, data: { active: true } });
    await prisma.customer.update({ where: { id: cid }, data: { salesOwnerId: 人.C } });
    重算();
    expect(await 我要处理的待确认({ id: 人.C, name: 人.C })).toHaveLength(1);
    expect(await 同意({ id: 人.C, name: 人.C }, pid)).toEqual({ ok: true });
  });
  it("没有上级的客户负责人停用 → 确认转系统管理员", async () => {
    const org = await 读组织于(prisma);
    await prisma.user.update({ where: { id: 人.N }, data: { active: false } });
    重算();
    const org2 = await 读组织于(prisma);
    expect(org.成员.has(人.N)).toBe(true);
    expect(确认人们(org2, 人.N, 人.C)).toEqual([人.D]);
  });
});

/** 客户名下未删项目数（含 _count 关联计数这条常见统计路径） */
async function 看全未删项目数(cid: string): Promise<number> {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: cid }, select: { _count: { select: { projects: true } } } });
  return c._count.projects;
}
