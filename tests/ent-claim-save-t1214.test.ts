/** T-1214 公海「领取并保存」、提交号防重、打码名换回真名。素材全编造 */
import { it, expect, beforeEach, vi } from "vitest";
const mocks = vi.hoisted(() => {
  // 两人并发：各自那一路认各自的人（共用一个对象改 id 会串）
  const { AsyncLocalStorage } = process.getBuiltinModule("node:async_hooks");
  return { 是谁: new AsyncLocalStorage<string>(), user: { id: "own_me", name: "王示例", email: "a@x", role: "SALES", title: "", avatar: null } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => {
  const 现在 = async () => ({ ...mocks.user, id: mocks.是谁.getStore() ?? mocks.user.id });
  return { requireUser: 现在, getCurrentUser: 现在 };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 领取并保存, 给客户建项目, 记项目沟通一次, 新项目分配数据 } from "@/app/(app)/customers/[id]/project-actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 向导查号码 } from "@/app/(app)/customers/number-actions";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { setSetting } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 规则 } from "@/lib/enterprise/rules";
import { 读账号偏好 } from "@/lib/user-pref-db";
import { 北京日期 } from "./helpers/beijing-date";
import { 沟通不是组员话 } from "@/lib/project/follow-needs-project-text";
import { 待分配不能动 } from "@/lib/enterprise/await-assign";

const 我 = "own_me";
let 客 = "";
const 时 = `${北京日期()} 00:00`;
const 项 = (name: string) => ({ name, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" });
const 沟 = (content = "聊了需求") => ({ type: "PHONE", content, occurredAt: 时, 节点: "潜客培育", 明确回复: false });
type 多 = Partial<Parameters<typeof 领取并保存>[0]>;
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); };
const 领存 = (多给: 多 = {}) => 以谁的身份(我, () => 领取并保存({ customerId: 客, 提交号: "submit-number-1", 项目: 项("二期设备"), 照建: false, 跟进: 沟(), ...多给 }));
const 项目们 = () => prisma.project.findMany({ where: { customerId: 客 }, select: { id: true, name: true, ownerId: true, nextStepText: true, pooledAt: true, _count: { select: { followUps: true } } }, orderBy: { createdAt: "asc" } });
const 沟通数 = () => prisma.followUp.count({ where: { customerId: 客 } });
const 在公海 = async () => !!(await prisma.customerPool.findUnique({ where: { customerId: 客 } }));
const 造 = async (名 = "示例科技公司", 线 = "内贸") => {
  客 = (await prisma.customer.create({ data: { name: 名, phone: "13800000004", salesOwnerId: "own_peer", bizLine: 线, pool: { create: {} }, contacts: { create: { name: "赵虚构", phone: "13800000004", isPrimary: true } } } })).id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [id, name] of [[我, "王示例"], ["own_peer", "李样例"], ["own_two", "周模拟"]]) {
    await prisma.user.create({ data: { id, email: `${id}@x.com`, name, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "内贸" } });
  }
  忘掉企业版范围();
});

it("领取并保存：恰好 1 个项目、沟通挂在它上面，回执带真客户名和编号", async () => {
  await 造();
  const r = await 领存({ 要传附件: true });
  expect(r).toMatchObject({ ok: true, customerId: 客, 客户名: "示例科技公司" });
  const ps = await 项目们();
  expect(ps).toHaveLength(1);
  expect(ps[0]).toMatchObject({ name: "二期设备", ownerId: 我, _count: { followUps: 1 } });
  if (r.ok) { expect(r.projectId).toBe(ps[0].id); expect(r.附件票?.followUpId).toBe(r.followUpId); }
  expect(await 在公海()).toBe(false);
});

it("项目名等于客户名：一次成", async () => {
  await 造();
  expect(await 领存({ 项目: 项("示例科技公司") })).toMatchObject({ ok: true });
  expect(await 项目们()).toHaveLength(1);
});

it("客户原有的公海项目带出来不丢", async () => {
  await 造();
  await prisma.project.create({ data: { name: "旧项目", customerId: 客, ownerId: "own_peer", creatorId: "own_peer", amount: 0, currency: "CNY", phase: "线索", node: "潜客培育", pooledAt: new Date(0) } });
  expect(await 领存()).toMatchObject({ ok: true });
  expect((await 项目们()).map((p) => [p.name, p.ownerId, p.pooledAt])).toEqual([["旧项目", 我, null], ["二期设备", 我, null]]);
});

it("没开项目但填了沟通和下一步：记到补的潜客培育上", async () => {
  await 造();
  const r = await 领存({ 项目: undefined, 跟进: { ...沟(), 下一步: "寄样品", 下一步时间: `${北京日期(3)} 10:00` } });
  expect(r).toMatchObject({ ok: true, 客户名: "示例科技公司" });
  const ps = await 项目们();
  expect(ps).toHaveLength(1);
  expect(ps[0]).toMatchObject({ name: "示例科技公司", nextStepText: "寄样品", _count: { followUps: 1 } });
  expect(await 沟通数()).toBe(1);
});

it.each([["开项目", {}], ["没开项目", { 项目: undefined }]] as [string, 多][])("沟通不合格整笔回滚、客户仍在公海（%s）", async (_, 多给) => {
  await 造();
  expect(await 领存({ ...多给, 跟进: 沟("") })).toMatchObject({ ok: false });
  expect(await 在公海()).toBe(true);
  expect(await 项目们()).toHaveLength(0);
  expect(await prisma.userPref.count()).toBe(0);
});

it("别业务线的客户（公海按业务线开着）：按领取原话拦，什么都不写", async () => {
  await 造("示例外贸公司", "外贸");
  await 设("enterprise.pool_by_line.on", true);
  const l = await 以谁的身份(我, () => 领取([客]));
  const r = await 领存();
  expect(r).toEqual({ ok: false, error: l.ok ? "领取竟然放行了" : l.error });
  expect(await 在公海()).toBe(true);
  expect(await 项目们()).toHaveLength(0);
});

it.each([["开项目", {}], ["没开项目", { 项目: undefined }]] as [string, 多][])("持有名额用完：整笔回滚（%s）", async (_, 多给) => {
  await 造();
  await 设("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [我]: 0 } } });
  const r = await 领存(多给);
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining("上限") });
  expect(await 在公海()).toBe(true);
  expect(await 项目们()).toHaveLength(0);
  expect(await 沟通数()).toBe(0);
  expect(await prisma.userPref.count()).toBe(0);
});

it("两人同时领同一位：只成一个，另一个什么都没建", async () => {
  await 造();
  const 做 = (id: string) => mocks.是谁.run(id, () => 以谁的身份(id, () => 领取并保存({ customerId: 客, 提交号: `submit-${id}`, 项目: { ...项("二期设备"), ownerId: id }, 跟进: 沟() })));
  const rs = await Promise.all([做(我), 做("own_two")]);
  expect(rs.filter((r) => r.ok)).toHaveLength(1);
  expect(await 项目们()).toHaveLength(1);
  expect(await 沟通数()).toBe(1);
});

it("同一提交号：原样再来认回；改了内容不当成功", async () => {
  await 造();
  const 一 = await 领存();
  const 二 = await 领存({ 照建: true });
  expect(二).toMatchObject({ ok: true, 已认回: true, 客户名: "示例科技公司" });
  if (一.ok && 二.ok) expect(二.projectId).toBe(一.projectId);
  const 三 = await 领存({ 跟进: 沟("改过的新内容") });
  expect(三).toMatchObject({ ok: false, error: "刚才那次已建好，这次改的没存", 已建好: { customerId: 客 } });
  expect(await 项目们()).toHaveLength(1);
  expect(await 沟通数()).toBe(1);
  expect(Object.keys(await 读账号偏好(我))).toEqual([]);
});

it("同一号并发发两次：只建一个，两次都认成功", async () => {
  await 造();
  const rs = await Promise.all([领存(), 领存()]);
  expect(rs.map((r) => r.ok)).toEqual([true, true]);
  expect(await 项目们()).toHaveLength(1);
});

it("给老客户加项目、只记到现有项目：同一号不建第二个、不记第二条", async () => {
  await 造();
  await 领存();
  const 加 = () => 以谁的身份(我, () => 给客户建项目({ customerId: 客, 提交号: "submit-number-2", 项目: 项("三期"), 跟进: 沟("三期需求") }));
  const a = await 加(), b = await 加();
  expect(a.ok && b.ok && a.projectId === b.projectId && b.已认回).toBe(true);
  expect(await 项目们()).toHaveLength(2);
  const pid = a.ok ? a.projectId : "";
  const 节点 = (await prisma.project.findUniqueOrThrow({ where: { id: pid } })).node;
  const 记 = (content = "补一句进展") => 以谁的身份(我, () => 记项目沟通一次("submit-number-3", pid, { ...沟(content), 节点, 阶段: "线索", 下一步: "回访", 下一步时间: `${北京日期(3)} 10:00` }));
  expect(await 记()).toMatchObject({ ok: true });
  expect(await 记()).toMatchObject({ ok: true, 已认回: true });
  expect(await 记("又改了")).toMatchObject({ ok: false, error: "刚才那次已建好，这次改的没存" });
  expect(await 沟通数()).toBe(3);
});

it("公海客户名里夹号码：用打码名当项目名，库里换回真名", async () => {
  await 造("示例张总13800138000");
  const q = await 以谁的身份(我, () => 向导查号码("手机号", "13800000004"));
  const 打码名 = (q.ok && q.撞?.name) || "";
  expect(打码名).toContain("*");
  const r = await 领存({ 项目: 项(打码名) });
  expect(r).toMatchObject({ ok: true, 客户名: "示例张总13800138000" });
  expect((await 项目们())[0].name).toBe("示例张总13800138000");
});

it.each([["开项目", {}], ["没开项目", { 项目: undefined }]] as [string, 多][])("还没领到手就要点联系人：名字里的号码打码（%s）；老客户照旧全名", async (_, 多给) => {
  await 造();
  await prisma.contact.deleteMany({ where: { customerId: 客 } });
  for (const name of ["钱编造13800138000", "孙杜撰"]) await prisma.contact.create({ data: { customerId: 客, name, phone: "13800000004" } });
  const r = await 领存(多给);
  expect(r).toMatchObject({ ok: false, 缺联系人: expect.anything() });
  expect(JSON.stringify(r)).not.toContain("13800138000");
  expect(JSON.stringify(r)).toContain("钱编造");
  expect(await 在公海()).toBe(true);
  // 同一位客户归我以后：名单是全名
  await prisma.customerPool.delete({ where: { customerId: 客 } });
  await prisma.customer.update({ where: { id: 客 }, data: { salesOwnerId: 我 } });
  const 老 = await 以谁的身份(我, () => 给客户建项目({ customerId: 客, 项目: 项("三期"), 跟进: 沟() }));
  expect(JSON.stringify(老)).toContain("13800138000");
});

it("没开项目只填沟通：成功后有记沟通的操作日志，带 带出下一步", async () => {
  await 造();
  const r = await 领存({ 项目: undefined, 跟进: { ...沟(), 下一步: "寄样品", 下一步时间: `${北京日期(3)} 10:00` } });
  expect(r).toMatchObject({ ok: true });
  const 行 = await prisma.auditLog.findFirst({ where: { entity: "FollowUp", action: "create", entityId: r.ok ? r.followUpId ?? "" : "" } });
  expect(行?.summary).toContain("记了一条沟通");
  expect(JSON.parse(行?.detail ?? "{}")).toMatchObject({ 写了下一步: true, 带出下一步: { 沟通id: r.ok ? r.followUpId : "" } });
});

it("没开项目只填沟通：内容只写「123」不能保存，客户仍在公海", async () => {
  await 造();
  expect(await 领存({ 项目: undefined, 跟进: 沟("123") })).toMatchObject({ ok: false });
  expect(await 在公海()).toBe(true);
  expect(await 项目们()).toHaveLength(0);
  expect(await 沟通数()).toBe(0);
});

it("认回带回 转走", async () => {
  await 造();
  await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales_mgr" } });
  忘掉企业版范围();
  const 多给: 多 = { 项目: { ...项("二期设备"), 分配方式: 1 } };
  await 设(规则.线索分配.key, true);
  const 一 = await 领存(多给);
  expect(一.ok ? "" : 一.error).toBe("");
  expect(一).toMatchObject({ ok: true, 转走: true });
  expect(await 领存(多给)).toMatchObject({ ok: true, 已认回: true, 转走: true });
});

it("持有上限差一个就满、客户带旧公海项目：拒，话里说清为什么要算两个", async () => {
  await 造();
  await prisma.project.create({ data: { name: "旧项目", customerId: 客, ownerId: "own_peer", creatorId: "own_peer", amount: 0, currency: "CNY", phase: "线索", node: "潜客培育", pooledAt: new Date(0) } });
  await 设("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
  expect(await 领存()).toMatchObject({ ok: false, error: expect.stringMatching(/要领 2 个.*客户带着的公海项目和这次新建的项目一起算/) });
  expect(await 在公海()).toBe(true);
});

it.each([["开了项目", true], ["没开项目", false]])("领取丢了回包、改过内容换新号再存（%s）：客户已归我就接着存，不说被领走、不再记一次领取", async (_, 开项目) => {
  await 造();
  const 项目 = (名: string) => (开项目 ? { 项目: 项(名) } : { 项目: undefined });
  expect(await 领存(项目("二期设备"))).toMatchObject({ ok: true });
  expect(await 领存({ ...项目("二期设备"), 跟进: 沟("改过的新内容") })).toMatchObject({ ok: false, 已建好: { customerId: 客 } });
  const 领取账 = () => prisma.auditLog.count({ where: { summary: { contains: "领取" } } });
  const 原账 = await 领取账(), 原沟通 = await 沟通数();
  expect(原账).toBeGreaterThan(0);
  expect(await 领存({ ...项目("三期设备"), 提交号: "submit-number-9", 跟进: 沟("改过的新内容") })).toMatchObject({ ok: true, customerId: 客, 客户名: "示例科技公司" });
  expect(await 沟通数()).toBe(原沟通 + 1);
  expect(await 项目们()).toHaveLength(开项目 ? 2 : 1);
  expect(await 领取账()).toBe(原账);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客 } })).salesOwnerId).toBe(我);
  expect(await 在公海()).toBe(false);
});

it.each([["开了项目", true], ["没开项目", false]])("真被别人领走了照旧拒（%s），什么都不写", async (_, 开项目) => {
  await 造();
  expect(await 以谁的身份("own_two", () => mocks.是谁.run("own_two", () => 领取([客])))).toMatchObject({ ok: true });
  const 原 = [(await 项目们()).length, await 沟通数()];
  const r = await 领存(开项目 ? {} : { 项目: undefined });
  expect(r).toMatchObject({ ok: false });
  expect(r.ok ? "" : r.error).toMatch(/领走|不在公海/);
  expect([(await 项目们()).length, await 沟通数()]).toEqual(原);
});

it("指定回复时间：认老客户时带出项目原值；改了操作日志写旧值和新值", async () => {
  await 造();
  const r = await 领存();
  const pid = r.ok ? r.projectId : "", D = 北京日期(3);
  expect(await 以谁的身份(我, () => 编辑项目(pid, { 指定回复开始: `${D} 10:00`, 指定回复结束: `${D} 17:00` }))).toMatchObject({ ok: true });
  const 资 = await 以谁的身份(我, () => 新项目分配数据(客));
  expect(资?.资料?.项目们).toMatchObject([{ id: pid, 回复开始: `${D} 10:00`, 回复结束: `${D} 17:00` }]);
  expect(await 以谁的身份(我, () => 编辑项目(pid, { 指定回复开始: `${D} 18:00`, 指定回复结束: null }))).toMatchObject({ ok: true });
  const 账 = (await prisma.auditLog.findMany({ where: { entityId: pid, action: "update" }, select: { summary: true } })).map((x) => x.summary);
  expect(账).toContainEqual(expect.stringContaining(`原来 开始 ${D} 10:00、结束 ${D} 17:00；现在 开始 ${D} 18:00、结束 —`));
});

it.each([
  ["只读账号", "admin", null, "沟通不是组员话"],
  ["项目定时待分配", "sales", new Date(`${北京日期(1)}T10:00:00+08:00`), "待分配不能动"],
] as const)("客户已归我、没开项目接着存：记不了沟通的照平常那句拒、什么都不写（%s）", async (_, bizRole, awaitAssignAt, 话) => {
  await 造();
  await prisma.customerPool.delete({ where: { customerId: 客 } });
  await prisma.customer.update({ where: { id: 客 }, data: { salesOwnerId: 我 } });
  await prisma.project.create({ data: { name: "在推项目", customerId: 客, ownerId: 我, creatorId: 我, amount: 0, currency: "CNY", phase: "线索", node: "潜客培育", awaitAssignAt } });
  await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole } });
  忘掉企业版范围();
  const r = await 领存({ 项目: undefined, 跟进: { ...沟(), 下一步: "寄样品", 下一步时间: `${北京日期(3)} 10:00` } });
  expect(r).toEqual({ ok: false, error: { 沟通不是组员话, 待分配不能动 }[话] });
  expect(await 沟通数()).toBe(0);
  expect((await 项目们())[0].nextStepText).toBeNull();
});
