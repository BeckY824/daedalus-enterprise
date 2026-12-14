/**
 * 1215A-06b：系统管理员手拨的「暂停 / 禁止」（组织架构「线索分配」，规则开着才看）管全部接收入口（Even E-1136 第 10 条、E-1137 第三节第 1–3 条、E-1139 第 01 条）。
 * 入口都经 回收暂停问题（不能接收 / 公海分不给 / 交接 / 项目转让 / 分给）或 公海自领问题，改那一处；这里钉：
 *   拦：转让（批量 / 单个）、指定分配（话照旧）、公海分配 / 自领、下拉候选、确认交接（在途，通知发起人）、规则关着不拦、恢复后放行；
 *   不拦：撤销转让、撤销自动分配、回收站找回 / 异议退回 / 撤回合并（这三条的实现不碰任何接收闸，源码守门）。
 * 时钟全部用注入的接收时钟；数据全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 分配线索, 自动分配线索, 撤销自动分配 } from "@/app/(app)/leads/assign-actions";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 不能接收, 公海分不给, 公海分配候选 } from "@/lib/owners";
import { 回收暂停问题, 公海自领问题, 存回收上限 } from "@/lib/enterprise/recycle-cap";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 软删客户, 恢复 } from "@/lib/enterprise/soft-delete";
import { 改项目 } from "@/lib/project/db";
import { 手动暂停接收话, 管理员暂停接收问题, 管全部接收的状态 } from "@/lib/enterprise/receive-pause";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string) =>
  (await prisma.customer.create({ data: { name: `客户${++序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: ownerId, bizLine: "内贸", addrCountry: "中国", addrProvince: "浙江省" } })).id;
const 项目 = async (customerId: string, ownerId: string) =>
  (await prisma.project.create({ data: { name: `项目${++序号}`, customerId, ownerId, creatorId: ownerId, bizLine: "内贸", assignMode: "暂不分配" } })).id;
const 客户归 = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { salesOwnerId: true } })).salesOwnerId;

const 设态 = async (u: 人, 态: "暂停" | "禁止" | null, 规则开 = true) => {
  await setSetting(规则.线索分配.key, 规则开);
  await setSetting(自动分配不参与key, 态 ? { [u.id]: 态 } : {});
  invalidateSettingsCache(); 忘掉企业版范围();
};
const 话 = (u: 人, 态: "暂停" | "禁止") => 手动暂停接收话(u.name, 态);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管理", "ADMIN", "director");
  市场 = await 造人("mkt", "市场同事", "SALES", "marketing_mgr");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales", "内贸");
  乙 = await 造人("yi", "销售乙某", "SALES", "sales", "内贸");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  await 设态(甲, null);
});

describe.each(["暂停"] as const)("手动%s：接收闸（1215A-06c：只有暂停管全部接收）", (态) => {
  it("转让客户（批量 / 单个换负责人同一动作）：拦、话说清、负责人不变；恢复后放行", async () => {
    await 设态(甲, 态);
    const c = await 客户(市场.id);
    const r = await 以(市场, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }));
    expect(r).toMatchObject({ ok: false, error: 话(甲, 态) });
    expect(await 客户归(c)).toBe(市场.id);
    await 设态(甲, null);
    expect(await 以(市场, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true, updated: 1 });
    expect(await 客户归(c)).toBe(甲.id);
  });
  it("接收闸三种方式（被动 / 主动 / 管理员交接）都拦；规则「线索分配」关着不看手拨态", async () => {
    await 设态(甲, 态);
    expect(await 不能接收(甲.id, "被动")).toBe(话(甲, 态));
    expect(await 不能接收(甲.id, "主动")).toBe(话(甲, 态));
    expect(await 回收暂停问题(甲.id, undefined, "管理员交接")).toBe(话(甲, 态));
    expect(await 管理员暂停接收问题(甲.id)).toBe(话(甲, 态));
    expect(await 不能接收(乙.id)).toBeNull(); // 别人不受影响
    await 设态(甲, 态, false);
    expect(await 不能接收(甲.id, "被动")).toBeNull();
    expect(await 管理员暂停接收问题(甲.id)).toBeNull();
    await 设态(甲, null);
    expect(await 不能接收(甲.id, "被动")).toBeNull();
  });
  it("公海分配 / 自领：公海分不给、自领问题都拦（自领也拦，E-1139 第 01 条；放开「暂停期间能自领」只管回收满，不放手拨）；恢复后放行", async () => {
    await 设态(甲, 态);
    const 我 = { id: 总管.id, role: "ADMIN" } as never;
    expect(await 公海分不给(我, 甲.id)).toBe(话(甲, 态));
    expect(await 公海自领问题(甲.id)).toContain(`你现在是「${态}」`);
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: true });
    expect(await 公海自领问题(甲.id)).toContain(`你现在是「${态}」`);
    await 设态(甲, null);
    expect(await 公海分不给(我, 甲.id)).toBeNull();
    expect(await 公海自领问题(甲.id)).toBeNull();
  });
  it("公海分配的下拉候选不出现 TA（和服务端同一判断）；恢复后出现", async () => {
    await 设态(甲, 态);
    const 我 = { id: 总管.id, role: "ADMIN" } as never;
    expect((await 以(总管, () => 公海分配候选(我))).map((u) => u.id)).not.toContain(甲.id);
    await 设态(甲, null);
    expect((await 以(总管, () => 公海分配候选(我))).map((u) => u.id)).toContain(甲.id);
  });
  it("指定分配：照旧被拦（指定入口自己的话，不被新闸改掉）；恢复后放行", async () => {
    await 设态(甲, 态);
    const c = await 客户(市场.id);
    const p = await 项目(c, 市场.id);
    expect(await 以(市场, () => 分配线索({ projectId: p, toUserId: 甲.id, line: "内贸" }))).toEqual({ ok: false, error: "只能指派给正常参与自动分配、业务线对得上的销售：他暂停 / 禁止了，或者不在这条线上" });
    await 设态(甲, null);
    expect(await 以(市场, () => 分配线索({ projectId: p, toUserId: 甲.id, line: "内贸" }))).toEqual({ ok: true });
  });
  it("确认交接在途：发起后接手人被暂停，确认那一刻拦、交接仍待确认、发起人收到原因；恢复后能确认", async () => {
    const c = await 客户(乙.id);
    await 设态(甲, null);
    const h = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 市场.id, customerIds: JSON.stringify([c]), status: "待确认" } });
    await 设态(甲, 态);
    const r = await 以(甲, () => 确认交接(h.id));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(话(甲, 态)) });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
    expect(await 客户归(c)).toBe(乙.id);
    await 设态(甲, null);
    expect((await 以(甲, () => 确认交接(h.id))).ok).toBe(true);
    expect(await 客户归(c)).toBe(甲.id);
  });
});

describe("手动禁止（1215A-06c）：只挡自动分配、指定分配，其余接收入口照旧放行", () => {
  it("接收闸 / 转让 / 公海分配 / 自领 / 下拉候选都放行", async () => {
    await 设态(甲, "禁止");
    expect(管全部接收的状态).toEqual(["暂停"]);
    expect(await 不能接收(甲.id, "被动")).toBeNull();
    expect(await 管理员暂停接收问题(甲.id)).toBeNull();
    const 我 = { id: 总管.id, role: "ADMIN" } as never;
    expect(await 公海分不给(我, 甲.id)).toBeNull();
    expect(await 公海自领问题(甲.id)).toBeNull();
    expect((await 以(总管, () => 公海分配候选(我))).map((u) => u.id)).toContain(甲.id);
    const c = await 客户(市场.id);
    expect(await 以(市场, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true, updated: 1 });
    expect(await 客户归(c)).toBe(甲.id);
  });
  it("指定分配照旧拦；自动分配照旧不挑 TA", async () => {
    await 设态(甲, "禁止");
    const c = await 客户(市场.id);
    const p = await 项目(c, 市场.id);
    expect((await 以(市场, () => 分配线索({ projectId: p, toUserId: 甲.id, line: "内贸" }))).ok).toBe(false);
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "禁止" });
    invalidateSettingsCache(); 忘掉企业版范围();
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    if (!r.ok) throw new Error(r.error);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(乙.id);
  });
  it("话：暂停找系统管理员或市场管理，禁止（以后扩了）只找系统管理员", () => {
    expect(手动暂停接收话("甲", "暂停")).toContain("系统管理员或市场管理");
    expect(手动暂停接收话("甲", "禁止")).not.toContain("市场管理");
    expect(手动暂停接收话("甲", "暂停")).not.toContain("被系统管理员设为");
  });
});

describe("手工退回异议放行手拨暂停（1215A-06c）：操作人是系统管理员 + 对象有「待手工退回」异议 + 异议人 = 新负责人，三条都满足才放行", () => {
  const 异议 = (o: { c: string; p?: string; 异议人: string; 状态?: string }) =>
    prisma.entTransferObjection.create({
      data: { ownerLogId: `log-${++序号}`, customerId: o.c, projectId: o.p ?? null, kind: o.p ? "项目" : "客户", targetKey: o.p ?? "customer", targetName: "编造对象", objectorUserId: o.异议人, operatorUserId: 市场.id, toOwnerId: 乙.id, status: o.状态 ?? "待手工退回", expiresAt: new Date(接收现在().getTime() + 86_400_000) },
    });
  it("客户：系统管理员改回给被暂停的异议人 = 放行；不是异议人（另一位被暂停的人）照拦；非系统管理员照拦；异议不是待手工退回照拦", async () => {
    await 设态(甲, "暂停");
    const c = await 客户(乙.id);
    await 异议({ c, 异议人: 甲.id });
    expect(await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true, updated: 1 });
    expect(await 客户归(c)).toBe(甲.id);
    // 非异议人：异议人是乙，新负责人甲（暂停）→ 拦
    const c2 = await 客户(乙.id);
    await 异议({ c: c2, 异议人: 乙.id });
    expect(await 以(总管, () => assignSalesOwner([c2], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: false, error: 话(甲, "暂停") });
    expect(await 客户归(c2)).toBe(乙.id);
    // 操作人不是系统管理员（市场管理）→ 拦
    const c3 = await 客户(乙.id);
    await 异议({ c: c3, 异议人: 甲.id });
    expect(await 以(市场, () => assignSalesOwner([c3], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: false, error: 话(甲, "暂停") });
    // 异议不是待手工退回 → 拦
    const c4 = await 客户(乙.id);
    await 异议({ c: c4, 异议人: 甲.id, 状态: "维持" });
    expect(await 以(总管, () => assignSalesOwner([c4], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: false, error: 话(甲, "暂停") });
  });
  it("客户：手工退回带了「随转」的项目 = 不放行手拨暂停，提示说清随转的项目不能给暂停接收的人；随转为空 / 只退客户本身照旧放行", async () => {
    await 设态(甲, "暂停");
    const c = await 客户(乙.id);
    const p = await 项目(c, 乙.id);
    await 异议({ c, 异议人: 甲.id });
    const 带随转 = await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因", 随转: [p] }));
    expect(带随转).toMatchObject({ ok: false });
    if (!带随转.ok) expect(带随转.error).toContain("随转的项目不能给暂停接收的人");
    expect(await 客户归(c)).toBe(乙.id);
    expect(await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因", 随转: [] }))).toMatchObject({ ok: true, updated: 1 });
    expect(await 客户归(c)).toBe(甲.id);
  });
  it("项目：系统管理员改回给被暂停的异议人 = 放行；不是异议人照拦", async () => {
    await 设态(甲, "暂停");
    const c = await 客户(乙.id);
    const p = await 项目(c, 乙.id);
    await 异议({ c, p, 异议人: 甲.id });
    const org = { id: 总管.id, role: "ADMIN" } as never;
    expect(await 以(总管, () => 改项目(org, p, { ownerId: 甲.id }))).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(甲.id);
    const p2 = await 项目(c, 乙.id);
    await 异议({ c, p: p2, 异议人: 乙.id });
    expect(await 以(总管, () => 改项目(org, p2, { ownerId: 甲.id }))).toMatchObject({ ok: false, error: 话(甲, "暂停") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p2 } })).ownerId).toBe(乙.id);
  });
});

describe("不拦：把东西还给原来的人（原负责人此刻被暂停也放行）", () => {
  it("撤销转让（撤销改负责人）：还给被暂停的原负责人，不拦", async () => {
    const c = await 客户(市场.id);
    const r = await 以(市场, () => assignSalesOwner([c], 乙.id, null, undefined, { 说明: "测试原因" }));
    if (!r.ok) throw new Error(JSON.stringify(r));
    await 设态(市场, "暂停");
    expect(await 以(市场, () => 撤销改负责人(r.原值 ?? [], 乙.id, r.带过来))).toMatchObject({ ok: true, updated: 1 });
    expect(await 客户归(c)).toBe(市场.id);
  });
  it("撤销自动分配：项目退回原负责人（被暂停），不拦", async () => {
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "禁止" }); // 先让乙是唯一被挑中的
    invalidateSettingsCache(); 忘掉企业版范围();
    const c = await 客户(市场.id);
    const p = await 项目(c, 市场.id);
    const r = await 以(市场, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    if (!r.ok) throw new Error(r.error);
    await 设态(市场, "暂停");
    expect(await 以(市场, () => 撤销自动分配(p, JSON.parse(JSON.stringify(r.还原))))).toEqual({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(市场.id);
  });
  it("回收站找回（动作级）：原负责人此刻被暂停，客户照常恢复、负责人不变", async () => {
    await 设态(甲, "暂停");
    const c = await 客户(甲.id);
    await prisma.$transaction((tx) => 软删客户(tx, [c]));
    expect(await 以(总管, () => 恢复({ id: 总管.id, role: "ADMIN" }, "Customer", c))).toMatchObject({ ok: true });
    expect(await 客户归(c)).toBe(甲.id);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { deletedAt: true } })).deletedAt).toBeNull();
  });
  it("回收站找回 / 异议退回原负责人 / 撤回合并：实现里不碰任何接收闸（源码守门）", () => {
    const 闸 = /不能接收|公海分不给|回收暂停问题|公海自领问题|管理员暂停|手动暂停|指定问题/;
    for (const f of ["src/lib/enterprise/soft-delete.ts", "src/lib/enterprise/objection-judge.ts"]) expect(readFileSync(f, "utf8"), f).not.toMatch(闸);
    const 合并 = readFileSync("src/lib/enterprise/project-merge.ts", "utf8");
    const 撤 = 合并.slice(合并.indexOf("export async function 撤回项目合并"));
    expect(撤.length).toBeGreaterThan(100);
    expect(撤).not.toMatch(闸);
  });
});
