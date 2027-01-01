/**
 * E-575 后续（#560 审查留的）：合并后「创建人仍只读看到留下的那条」的补测，和项目合并同类缺口。
 * 客户：非市场反例、规则关着不变、只看某人 / 只读管理员（设了业务线）/ 市场管理各一条、写操作经 action 被拒（加沟通、转、删）、公海不显示、回收站恢复后再可见。
 * 项目：运营建的项目被并进销售的项目后，项目页（市场项目条件）、范围（看得到的项目）仍只看进度；撤回即消失、公海不显示、回收站恢复再可见、写被拒、点不进详情。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围, 并入留下客户, 并入留下项目, 企业版范围 } from "@/lib/biz-core/visibility";
import { 照限定 } from "@/lib/team-scope";
import { 规则 } from "@/lib/biz-core/rules";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { 到卡, 退款卡落点 } from "@/lib/biz-core/proof-card";
import { 我的通知 } from "@/lib/enterprise/notify";
import { 市场进不了详情 } from "@/lib/biz-core/market-view-db";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 市场部门key } from "@/lib/biz-core/market";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { assignSalesOwner, deleteCustomers } from "@/app/(app)/customers/actions";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 销售: 人, 销售二: 人, 渠运: 人, 另一渠运: 人, 市管: 人, 看客: 人, 只读管: 人;
let 序 = 0;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string, 创建人?: string) {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } }, ...(创建人 ? { creator: { create: { userId: 创建人 } } } : {}) },
  })).id;
}
async function 项目(ownerId: string, customerId: string, creatorId: string) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId } })).id;
}
const 并客 = async (留: string, 被并: string) => {
  const r = await 执行合并(prisma, 留, 被并, 销售, { 已核对: true });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};
const 并项 = async (留: string, 被并: string) => {
  const r = await 执行项目合并(prisma, 留, 被并, 销售, { 已核未开票: true });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};
const 作为 = <T,>(谁: 人, fn: () => Promise<T>) => {
  登录.user = { id: 谁.id, name: 谁.name, email: `${谁.name}@t`, role: 谁.role, title: "", avatar: null };
  忘掉企业版范围();
  return 照限定(() => 以谁的身份(谁.id, fn));
};
const 看客户 = async (谁: 人, id: string) => !!(await 作为(谁, () => prisma.customer.findFirst({ where: { id }, select: { id: true } })));
/** 客户列表那种带「不在公海」的读 */
const 看客户非公海 = async (谁: 人, id: string) => !!(await 作为(谁, () => prisma.customer.findFirst({ where: { id, pool: { is: null } }, select: { id: true } })));
const 客户只读 = async (谁: 人, id: string) => (await 以谁的身份(谁.id, () => 企业版范围(raw)))?.别人的.has(id) ?? false;
const 看项目 = async (谁: 人, id: string) => !!(await 作为(谁, () => prisma.project.findFirst({ where: { id }, select: { id: true } })));
const 列表里 = async (谁: 人, id: string) => {
  const r = await 作为(谁, () => 读项目列表({ id: 谁.id, name: 谁.name, role: 谁.role }, {}, 公海超时收回, undefined));
  return r.行.find((x) => x.id === id);
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  销售 = await 造人("xs", "销售", "SALES");
  销售二 = await 造人("xs2", "销售二", "SALES");
  渠运 = await 造人("qy", "渠运", "SALES");
  另一渠运 = await 造人("qy2", "另一渠运", "SALES");
  市管 = await 造人("sg", "市管", "SALES");
  看客 = await 造人("kk", "看客", "SALES");
  只读管 = await 造人("ro", "只读管", "SALES");
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({ data: [
    { userId: 老板.id, bizRole: "director" }, { userId: 销售.id, bizRole: "sales" }, { userId: 销售二.id, bizRole: "sales" },
    { userId: 市管.id, bizRole: "marketing_mgr", deptId: 市场部 },
    { userId: 渠运.id, bizRole: "channel_ops", deptId: 市场部, managerId: 市管.id, line: "外贸" }, { userId: 另一渠运.id, bizRole: "channel_ops", deptId: 市场部 },
    { userId: 看客.id, bizRole: "sales" }, { userId: 只读管.id, bizRole: "admin", line: "外贸" },
  ] });
  await setSetting("business", { projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("客户：合并后创建人仍只读看到留下的客户（补测）", () => {
  it("非市场反例：B 由销售二建、归销售，合并后销售二仍看不到 A；并入名单也是空", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 销售二.id);
    await 并客(留, 被并);
    expect(await 看客户(销售二, 留)).toBe(false);
    expect(await 并入留下客户(raw, [销售二.id])).toEqual([留]); // 名单按合并单写的；真正放不放开看 市场的人（销售二不是市场成员，不带进范围）
    expect((await 以谁的身份(销售二.id, () => 企业版范围(raw)))?.市场并入).toBeUndefined();
  });

  it("组织规则关着：不限定，渠运合并前后都看得到、范围里没有并入名单", async () => {
    await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: "false" } });
    invalidateSettingsCache();
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    expect(await 看客户(渠运, 留)).toBe(true);
    await 并客(留, 被并);
    expect(await 看客户(渠运, 留)).toBe(true);
    expect((await 以谁的身份(渠运.id, () => 企业版范围(raw)))?.市场并入).toBeUndefined();
  });

  it("只看某人：看客设了只看渠运，合并后看得到留下的、只读", async () => {
    await setSetting(只看某人键, { [看客.id]: 渠运.id });
    invalidateSettingsCache();
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    expect(await 看客户(看客, 留)).toBe(false);
    await 并客(留, 被并);
    expect(await 看客户(看客, 留)).toBe(true);
    expect(await 客户只读(看客, 留)).toBe(true);
  });

  it("只读管理员（设了业务线）：同线的渠运建的客户被并走，留下的变得看得到、只读", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    expect(await 看客户(只读管, 留)).toBe(false);
    const 单 = await 并客(留, 被并);
    expect(await 看客户(只读管, 留)).toBe(true);
    await 撤回合并(prisma, 单, 销售);
    expect(await 看客户(只读管, 留)).toBe(false);
  });

  it("市场管理：直属下级渠运建的客户被并走，市场管理看得到留下的、只读；撤回后看不到", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    expect(await 看客户(市管, 留)).toBe(false);
    const 单 = await 并客(留, 被并);
    expect(await 看客户(市管, 留)).toBe(true);
    expect(await 客户只读(市管, 留)).toBe(true);
    await 撤回合并(prisma, 单, 销售);
    expect(await 看客户(市管, 留)).toBe(false);
  });

  it("写操作经 action 被拒：渠运对留下的客户加沟通、转负责人、删除都不成", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    await 并客(留, 被并);
    expect(await 看客户(渠运, 留)).toBe(true);
    const 跟进 = await 作为(渠运, () => saveFollowUp({ customerId: 留, type: "PHONE", content: "试试写一条", status: "COMPLETED", occurredAt: new Date().toISOString() }));
    expect(跟进.ok).toBe(false);
    const 转 = await 作为(渠运, () => assignSalesOwner([留], 另一渠运.id));
    expect(转.ok).toBe(false);
    const 删 = await 作为(渠运, () => deleteCustomers([留]));
    expect(删.ok).toBe(false);
    const 还在 = await raw.customer.findUniqueOrThrow({ where: { id: 留 } });
    expect(还在.salesOwnerId).toBe(销售.id);
    expect(还在.deletedAt).toBeNull();
    expect(await raw.followUp.count({ where: { customerId: 留 } })).toBe(0);
  });

  it("公海：留下的进了公海，客户列表那种「不在公海」的读不再露出；名单本身不滤（读时判），移出公海又回来", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    await 并客(留, 被并);
    expect(await 看客户非公海(渠运, 留)).toBe(true);
    await raw.customerPool.create({ data: { customerId: 留, userId: 销售.id } });
    expect(await 看客户非公海(渠运, 留)).toBe(false);
    expect(await 并入留下客户(raw, [渠运.id])).toEqual([留]);
    await raw.customerPool.delete({ where: { customerId: 留 } });
    expect(await 看客户非公海(渠运, 留)).toBe(true);
  });

  it("回收站：留下的进了回收站不露出，恢复后马上再看得到（名单不缓存这层）", async () => {
    const 留 = await 客户(销售.id, 销售.id);
    const 被并 = await 客户(销售.id, 渠运.id);
    await 并客(留, 被并);
    expect(await 看客户(渠运, 留)).toBe(true);
    await raw.customer.update({ where: { id: 留 }, data: { deletedAt: new Date() } });
    expect(await 看客户(渠运, 留)).toBe(false);
    await raw.customer.update({ where: { id: 留 }, data: { deletedAt: null } });
    expect(await 看客户(渠运, 留)).toBe(true);
  });

  it("并入名单过警戒线（300）：记告警、名单仍带上", async () => {
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const 留 = await 客户(销售.id, 销售.id);
    const 行 = Array.from({ length: 305 }, (_, i) => ({ kind: "客户", fromId: `被并${i}`, intoId: `留${i}`, status: "已合并", byUserId: 销售.id, fromName: "x", fromCreatorId: 渠运.id, detail: "{}" }));
    await raw.entCustomerMerge.createMany({ data: 行 });
    const 名单 = await 并入留下客户(raw, [渠运.id]);
    expect(名单.length).toBe(305);
    expect(警.mock.calls.some((c) => String(c[0]).includes("警戒"))).toBe(true);
    void 留;
    警.mockRestore();
  });
});

describe("项目：合并后创建人仍只看进度地看到留下的项目", () => {
  /** 销售的客户下两个项目：A 销售建，B 渠运建、已分给销售 */
  const 造 = async () => {
    const c = await 客户(销售.id, 销售.id);
    const A = await 项目(销售.id, c, 销售.id);
    const B = await 项目(销售.id, c, 渠运.id);
    return { c, A, B };
  };

  it("渠运：合并前看得到自己建的 B、看不到 A；合并后 A 在范围里、项目页那行只看进度、点不进详情；创建人不改；撤回后消失", async () => {
    const { A, B } = await 造();
    expect(await 看项目(渠运, B)).toBe(true);
    expect(await 看项目(渠运, A)).toBe(false);
    const 单 = await 并项(A, B);
    expect(await 并入留下项目(raw, [渠运.id])).toEqual([A]);
    expect(await 看项目(渠运, A)).toBe(true);
    const 行 = await 列表里(渠运, A);
    expect(行).toBeTruthy();
    expect(行?.只看进度).toBe(true);
    expect(await 作为(渠运, () => 市场进不了详情(渠运.id, A))).toBe(true);
    // 带落点（?card=…#…）的消息链接也认得出是哪个项目，照样改链列表（T-1549）
    await prisma.entNotice.create({ data: { userId: 渠运.id, kind: "财务待办", title: "带落点", link: 到卡(A, 退款卡落点), dedupeKey: "t1549", feishuStatus: "没推" } });
    expect((await 作为(渠运, () => 我的通知(渠运.id, 100))).find((n) => n.title === "带落点")?.link).toBe("/projects");
    expect((await raw.project.findUniqueOrThrow({ where: { id: A } })).creatorId).toBe(销售.id);
    expect(await 看项目(另一渠运, A)).toBe(false); // 别的渠运没建过
    expect(await 列表里(另一渠运, A)).toBeUndefined();
    const r = await 撤回项目合并(prisma, 单, 销售);
    expect(r.ok).toBe(true);
    expect(await 看项目(渠运, A)).toBe(false);
    expect(await 列表里(渠运, A)).toBeUndefined();
    expect(await 看项目(渠运, B)).toBe(true);
  });

  it("链式：A 并入 B、B 并入 C，A 的创建人看到的是 C", async () => {
    const c = await 客户(销售.id, 销售.id);
    const C = await 项目(销售.id, c, 销售.id);
    const B = await 项目(销售.id, c, 销售.id);
    const A = await 项目(销售.id, c, 渠运.id);
    await 并项(B, A);
    await 并项(C, B);
    expect(await 并入留下项目(raw, [渠运.id])).toEqual([C]);
    expect(await 看项目(渠运, C)).toBe(true);
    expect(await 看项目(渠运, B)).toBe(false);
  });

  it("非市场反例：B 由销售二建，合并后销售二看不到 A", async () => {
    const { A } = await 造();
    const c2 = await 客户(销售.id, 销售.id);
    const A2 = await 项目(销售.id, c2, 销售.id);
    const B2 = await 项目(销售.id, c2, 销售二.id);
    await 并项(A2, B2);
    expect(await 看项目(销售二, A2)).toBe(false);
    expect(await 列表里(销售二, A2)).toBeUndefined();
    void A;
  });

  it("组织规则关着不变；只看某人、市场管理（直属下级建的）、只读管理员（设了业务线，范围同客户那一支，项目走按线）各一条", async () => {
    const { A, B } = await 造();
    await 并项(A, B);
    // 只看某人
    await setSetting(只看某人键, { [看客.id]: 渠运.id });
    invalidateSettingsCache();
    expect(await 看项目(看客, A)).toBe(true);
    // 市场管理
    expect(await 看项目(市管, A)).toBe(true);
    expect((await 列表里(市管, A))?.只看进度).toBe(true);
    // 只读管理员：看全部不限定，行为不因合并而变（项目走按线那一支，不吃并入名单）
    expect(await 看项目(只读管, A)).toBe(false);
    // 规则关着：不限定，范围里没有并入名单
    await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: "false" } });
    invalidateSettingsCache();
    expect((await 以谁的身份(渠运.id, () => 企业版范围(raw)))?.市场并入项目).toBeUndefined();
    expect(await 看项目(渠运, A)).toBe(true);
  });

  it("只看某人：并入留下的项目只按「那个人」建的算、不含本人自建的（否则列表有、详情 404）；那个人建的照旧看得到（E-850 审查必改 4）", async () => {
    const c = await 客户(销售.id, 销售.id);
    const A = await 项目(销售.id, c, 销售.id);
    const 本人建 = await 项目(销售.id, c, 看客.id);
    await 并项(A, 本人建);
    await setSetting(只看某人键, { [看客.id]: 渠运.id });
    invalidateSettingsCache();
    expect(await 看项目(看客, A)).toBe(false);
    expect(await 列表里(看客, A)).toBeUndefined();
    // 对照：那个人（渠运）建的被并走，留下的 A 看得到
    const A2 = await 项目(销售.id, c, 销售.id);
    const 渠运建 = await 项目(销售.id, c, 渠运.id);
    await 并项(A2, 渠运建);
    expect(await 看项目(看客, A2)).toBe(true);
  });

  it("公海：留下的项目进了公海不再靠合并这条露出（项目页没有）；放回来又出现；回收站恢复后再可见", async () => {
    const { A, B } = await 造();
    await 并项(A, B);
    expect(await 列表里(渠运, A)).toBeTruthy();
    await raw.project.update({ where: { id: A }, data: { pooledAt: new Date() } });
    expect(await 列表里(渠运, A)).toBeUndefined();
    expect(await 并入留下项目(raw, [渠运.id])).toEqual([A]); // 名单不滤，读时判
    await raw.project.update({ where: { id: A }, data: { pooledAt: null } });
    expect(await 列表里(渠运, A)).toBeTruthy();
    await raw.project.update({ where: { id: A }, data: { deletedAt: new Date() } });
    expect(await 看项目(渠运, A)).toBe(false);
    expect(await 列表里(渠运, A)).toBeUndefined();
    await raw.project.update({ where: { id: A }, data: { deletedAt: null } });
    expect(await 看项目(渠运, A)).toBe(true);
  });

  it("写被拒：渠运改、删留下的项目都不成（具体的范围错误；删后 deletedAt 仍空）；经 action 项目下加沟通、推进阶段也被拒", async () => {
    const { A, B } = await 造();
    await 并项(A, B);
    const 错 = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as Error).message; } return null; };
    const 改 = await 错(作为(渠运, () => prisma.project.update({ where: { id: A }, data: { name: "改名" } })));
    expect(改).toMatch(/范围|只读|看得到|没有权限|权限/);
    const 删 = await 错(作为(渠运, () => prisma.project.delete({ where: { id: A } })));
    expect(删).toMatch(/范围|只读|看得到|没有权限|权限/);
    const 还在 = await raw.project.findUniqueOrThrow({ where: { id: A } });
    expect(还在.name).not.toBe("改名");
    expect(还在.deletedAt).toBeNull();
    // 项目侧 action：项目下加沟通、推进阶段
    const c = 还在.customerId;
    const 跟进 = await 作为(渠运, () => saveFollowUp({ customerId: c, projectId: A, type: "PHONE", content: "试试写一条", status: "COMPLETED", occurredAt: new Date().toISOString() }));
    expect(跟进.ok).toBe(false);
    expect(await raw.followUp.count({ where: { customerId: c } })).toBe(0);
    const 前 = await raw.project.findUniqueOrThrow({ where: { id: A }, select: { phase: true, node: true } });
    const 推 = await 作为(渠运, () => 改项目节点(A, { phase: "成交", node: "已签约" }));
    expect(推.ok).toBe(false);
    expect(await raw.project.findUniqueOrThrow({ where: { id: A }, select: { phase: true, node: true } })).toEqual(前);
  });

  it("撤回链中间一环：项目 A 并入 B、B 并入 C，撤回 B 并入 C 后落回 B", async () => {
    const c = await 客户(销售.id, 销售.id);
    const C = await 项目(销售.id, c, 销售.id);
    const B = await 项目(销售.id, c, 销售.id);
    const A = await 项目(销售.id, c, 渠运.id);
    await 并项(B, A);
    const 单 = await 并项(C, B);
    expect(await 并入留下项目(raw, [渠运.id])).toEqual([C]);
    const r = await 撤回项目合并(prisma, 单, 销售);
    expect(r.ok).toBe(true);
    expect(await 并入留下项目(raw, [渠运.id])).toEqual([B]);
    expect(await 看项目(渠运, B)).toBe(true);
    expect(await 看项目(渠运, C)).toBe(false);
  });

  it("按部门设的销售（E-858 起不算市场成员）不转向；市场角色（渠运）点自己建的、被并走后留下的 A 转回列表那行不 404；市场角色直接开 A 也转向", async () => {
    const 部门 = (await raw.entDept.create({ data: { name: "品牌部" } })).id;
    const 部门人 = await 造人("bm", "部门人", "SALES");
    await raw.entMember.create({ data: { userId: 部门人.id, bizRole: "sales", deptId: 部门 } });
    await raw.setting.upsert({ where: { key: 市场部门key }, update: { value: JSON.stringify([部门]) }, create: { key: 市场部门key, value: JSON.stringify([部门]) } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const c = await 客户(销售.id, 销售.id);
    const A = await 项目(销售.id, c, 销售.id);
    const B = await 项目(销售.id, c, 部门人.id);
    await 并项(A, B);
    expect(await 并入留下项目(raw, [部门人.id])).toEqual([A]); // 数据口径不变，只是不再给转向
    const 去 = await 作为(部门人, () => 项目页去向(登录.user!, A));
    // E-858：放在品牌部（市场部门设置）的销售不再算市场成员，不转向（按业务角色认）
    expect(去.种).not.toBe("转向");
    // 别的销售没建过，仍无
    expect((await 作为(销售二, () => 项目页去向(登录.user!, A))).种).not.toBe("转向");
    // 市场角色（渠运）直接开 A 也转向，不再 404
    const A2 = await 项目(销售.id, c, 销售.id);
    const B2 = await 项目(销售.id, c, 渠运.id);
    await 并项(A2, B2);
    const 市场去 = await 作为(渠运, () => 项目页去向(登录.user!, A2));
    expect(市场去.种).toBe("转向");
    expect((市场去 as { 到: string }).到).toContain(`hl=${encodeURIComponent(A2)}`);
  });
});
