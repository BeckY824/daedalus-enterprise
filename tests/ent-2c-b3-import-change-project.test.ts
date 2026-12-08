/**
 * 2C 第 3 批：导入「改项目」（enterprise-import/project-target.ts）走收口 node-write.ts。
 * 一、same-result（迁移前的代码上先跑绿、迁完不改一个字照样绿）：换负责人 + 改节点、清负责人进公海 + 改节点、出公海 + 改节点——
 *     留痕先后、留痕 userId、进公海另一行 pool-release 留痕、出公海另一行 transfer 留痕、撤培育计划。
 * 二、行为变化只有两处（E-527，Even 11-29：「两处都一致，导入同手动」）：
 *     1. 导入把项目改进订单：不固定实际提成（E-692 ③①A，客户 12-02 定，取代 E-527 当时的「同手动」）；手动进订单照旧固定；
 *     2. 导入把线索从线索流失改回进行中：作废还没用掉的待补，已用掉的不回收（只作废判无效记的那种）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改项目, 读项目, 无主入池理由 } from "@/lib/enterprise-import/project-target";
import { 改项目节点 } from "@/lib/project/node-write";
import { 公海无负责人 } from "@/lib/project/pool-owner";
import { 培育计划来源, 撤培育计划话 } from "@/lib/project/nurture-plan";
import { 将回收提醒头 } from "@/lib/project/timeout";
import type { 值表 } from "@/lib/enterprise-import/values";

let 导入人: string, 乙: string, 丙: string, 客户: string;
let 序 = 0;

const 建人 = async (email: string) => (await raw.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
const 项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 乙, creatorId: 导入人, phase: "线索", node: "潜客培育", ...补 } })).id;
const 项 = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });
/** 按建的先后（cuid 递增）排；进 / 出公海那行痕的 at 是导入给的「现在」，不能按 at 排 */
const 痕们 = async (projectId: string) =>
  (await raw.projectNodeLog.findMany({ where: { projectId }, orderBy: { id: "asc" } })).map(({ id: _i, projectId: _p, at: _a, ...余 }) => 余);
const 计划们 = (projectId: string) => raw.followPlan.count({ where: { projectId, autoBy: 培育计划来源, done: false } });
const 造计划 = (projectId: string, ownerId: string) =>
  raw.followPlan.create({ data: { ownerId, customerId: 客户, projectId, subject: "自动培育", plannedAt: new Date("2026-12-20T02:00:00Z"), autoBy: 培育计划来源, done: false } as never });
/** 跑一次导入「改项目」：现值取库里当前的（同导入执行的做法） */
const 改 = (id: string, 改动: 值表) =>
  prisma.$transaction(async (tx) => 改项目(tx, id, 改动, (await 读项目(tx, id))!, "2000-11-29T03:00:00.000Z", 导入人));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  导入人 = await 建人("imp");
  乙 = await 建人("yi");
  丙 = await 建人("bing");
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("same-result：改项目的负责人 / 公海列 + 节点", () => {
  it("换负责人 + 改节点：负责人换、节点变，只一行变更痕（userId 取新负责人），自动培育计划撤掉", async () => {
    const id = await 项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    await 造计划(id, 乙);
    await 改(id, { ownerId: 丙, stage: "线索验证", status: "OPEN" });
    expect(await 项(id)).toMatchObject({ ownerId: 丙, awaitAssignAt: null, phase: "线索", node: "线索验证", result: null, pooledAt: null });
    expect(await 痕们(id)).toEqual([
      expect.objectContaining({ userId: 丙, kind: "node", fromPhase: "线索", fromNode: "潜客培育", fromResult: null, toPhase: "线索", toNode: "线索验证", toResult: null }),
    ]);
    expect(await 计划们(id)).toBe(0);
  });

  it("清负责人进公海 + 改节点：先一行节点痕（userId 取原负责人）、再一行 pool-release 痕；pooledAt 写上、负责人是公海占位、计划撤掉", async () => {
    const id = await 项目();
    await 造计划(id, 乙);
    await 改(id, { ownerId: null, stage: "线索验证", status: "OPEN" });
    const p = await 项(id);
    expect(p).toMatchObject({ ownerId: 公海无负责人, phase: "线索", node: "线索验证", result: null });
    expect(p.pooledAt).toBeInstanceOf(Date);
    expect(await 痕们(id)).toEqual([
      expect.objectContaining({ userId: 乙, kind: "node", fromNode: "潜客培育", toNode: "线索验证" }),
      expect.objectContaining({ userId: 乙, kind: "pool-release", reason: 无主入池理由, fromOwnerId: 乙, toOwnerId: null, fromNode: "线索验证", toNode: "线索验证" }),
    ]);
    expect(await 计划们(id)).toBe(0);
  });

  it("出公海（给了负责人）+ 改节点：先节点痕、再 transfer 痕（userId 取新负责人），pooledAt 清空", async () => {
    const id = await 项目({ ownerId: 公海无负责人, pooledAt: new Date(Date.now() - 30 * 86400_000) });
    await 改(id, { ownerId: 丙, stage: "线索验证", status: "OPEN" });
    expect(await 项(id)).toMatchObject({ ownerId: 丙, node: "线索验证", pooledAt: null });
    expect(await 痕们(id)).toEqual([
      expect.objectContaining({ userId: 丙, kind: "node", fromNode: "潜客培育", toNode: "线索验证" }),
      expect.objectContaining({ userId: 丙, kind: "transfer", fromOwnerId: null, toOwnerId: 丙, fromNode: "线索验证", toNode: "线索验证" }),
    ]);
  });

  it("只改结局为线索流失（节点不动、在潜客培育上）：closedAt 写上、一行痕、计划撤掉", async () => {
    const id = await 项目();
    await 造计划(id, 乙);
    await 改(id, { stage: "潜客培育", status: "线索流失" });
    expect(await 项(id)).toMatchObject({ node: "潜客培育", result: "线索流失", closedAt: expect.any(Date) });
    expect(await 痕们(id)).toEqual([expect.objectContaining({ userId: 乙, fromResult: null, toResult: "线索流失" })]);
    expect(await 计划们(id)).toBe(0);
  });
});

describe("新行为 1：导入改进订单不固定实际提成（E-692 ③①A）；手动进订单照旧固定", () => {
  const 进订单 = (id: string) => 改(id, { stage: "生产备货", status: "OPEN" });
  it("导入：有提成行、填过底价 → 进订单了但不固定（无实际提成）", async () => {
    const id = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000 } });
    await 进订单(id);
    expect(await 项(id)).toMatchObject({ phase: "订单", node: "生产备货" });
    const c = await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } });
    expect(c.fixedAt).toBeNull();
    expect(c.fixedTotal).toBeNull();
  });
  it("手动进订单（改项目节点不带来源）：照旧固定（fixedAt、成交金额、底价、合计都写上）", async () => {
    const id = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000 } });
    await prisma.$transaction((tx) => 改项目节点(tx, {
      projectId: id, 从: { phase: "商机", node: "首款到账", result: null }, 到: { phase: "订单", node: "生产备货", result: null },
      操作人: { id: 乙 }, 另写: {}, 留痕: { userId: 乙 },
    }));
    const c = await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } });
    expect(c.fixedAt).toBeInstanceOf(Date);
    expect(c).toMatchObject({ fixedDeal: 100000, fixedBase: 80000 });
    expect(c.fixedTotal).not.toBeNull();
  });
  it("不该触发：没有提成行 → 不建；有提成行但没填底价 → 不固定；同阶段换节点 → 不固定", async () => {
    const 没行 = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await 进订单(没行);
    expect(await raw.entCommission.count({ where: { projectId: 没行 } })).toBe(0);
    const 没底价 = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: 没底价 } });
    await 进订单(没底价);
    expect((await raw.entCommission.findUniqueOrThrow({ where: { projectId: 没底价 } })).fixedAt).toBeNull();
    const 同阶段 = await 项目({ phase: "订单", node: "生产备货", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: 同阶段, basePrice: 80000 } });
    await 改(同阶段, { stage: "物流运输", status: "OPEN" });
    expect((await raw.entCommission.findUniqueOrThrow({ where: { projectId: 同阶段 } })).fixedAt).toBeNull();
  });
});

describe("新行为 2：导入把线索从线索流失改回，作废没用掉的待补，已用掉的不回收", () => {
  const 补 = (projectId: string, 补充: Record<string, unknown> = {}) => raw.entLeadMakeup.create({ data: { userId: 乙, projectId, ...补充 } });
  it("会触发：判无效记的待补，没用掉的作废（voidAt 写上）、已用掉的不动", async () => {
    const id = await 项目({ node: "线索验证", result: "线索流失", closedAt: new Date(Date.now() - 30 * 86400_000) });
    const 未用 = await 补(id);
    const 已用 = await 补(id, { usedAt: new Date("2026-11-25T00:00:00Z"), usedAssignId: "a1", usedProjectId: "p1" });
    await 改(id, { stage: "线索验证", status: "OPEN" });
    expect((await 项(id)).result).toBeNull();
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: 未用.id } })).voidAt).toBeInstanceOf(Date);
    const 用 = await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: 已用.id } });
    expect(用.voidAt).toBeNull();
    expect(用.usedAt).toBeInstanceOf(Date);
  });
  it("不该触发：线索流失 → 线索流失（只换节点）、主动放弃记的待补（kind 有值）、进行中 → 线索流失，待补都不动", async () => {
    const 仍流失 = await 项目({ node: "线索验证", result: "线索流失", closedAt: new Date(Date.now() - 30 * 86400_000) });
    const a = await 补(仍流失);
    await 改(仍流失, { stage: "线索推进", status: "线索流失" });
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: a.id } })).voidAt).toBeNull();
    const 放弃 = await 项目({ node: "线索验证", result: "线索流失", closedAt: new Date(Date.now() - 30 * 86400_000) });
    const b = await 补(放弃, { kind: "giveup" });
    await 改(放弃, { stage: "线索验证", status: "OPEN" });
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: b.id } })).voidAt).toBeNull();
    const 进行中 = await 项目({ node: "线索验证" });
    const c = await 补(进行中);
    await 改(进行中, { stage: "线索验证", status: "线索流失" });
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: c.id } })).voidAt).toBeNull();
  });
});

/* ───────────── r4：第 3 批审查（1a06173e）补的测试 ───────────── */

const 提成固定了 = (c: { fixedAt: Date | null; fixedDeal: number | null; fixedBase: number | null; fixedRateBase: number | null; fixedRatePremium: number | null; fixedTotal: number | null }) =>
  [c.fixedAt, c.fixedDeal, c.fixedBase, c.fixedRateBase, c.fixedRatePremium, c.fixedTotal].some((x) => x !== null);

describe("第三处行为变化（审查必改 1）：导入把项目改出订单，清掉已固定的实际提成，再进订单按当时的比例重算", () => {
  it("订单上已固定 → 导入改回商机：fixed* 全清空（同手动那支兜底，保留这一行为）", async () => {
    const id = await 项目({ phase: "订单", node: "生产备货", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000, fixedAt: new Date(Date.now() - 30 * 86400_000), fixedDeal: 100000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 9999 } });
    await 改(id, { stage: "首款到账", status: "OPEN" });
    expect(await 项(id)).toMatchObject({ phase: "商机", node: "首款到账" });
    const c = await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } });
    expect(提成固定了(c)).toBe(false);
    expect(c.basePrice).toBe(80000); // 底价本身不动
  });
  it("撤回一次「改进订单」的导入：改进订单时固定、撤回（改回原节点）后 fixed* 回到未固定，不剩没赢单却有实际提成的", async () => {
    const id = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000 } });
    await 改(id, { stage: "生产备货", status: "OPEN" });
    expect(提成固定了(await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } }))).toBe(false); // 导入进订单不固定（E-692 ③①A）
    await 改(id, { stage: "首款到账", status: "OPEN" }); // 撤回 = 把改前的值写回
    expect(提成固定了(await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } }))).toBe(false);
    expect(await 项(id)).toMatchObject({ phase: "商机", node: "首款到账" });
  });
});

describe("撤回导入把项目改出订单（E-726 审查必改 1）：撤回改回订单时提成按手动重新固定", () => {
  const 撤着改 = (id: string, 改动: 值表) =>
    prisma.$transaction(async (tx) => 改项目(tx, id, 改动, (await 读项目(tx, id))!, "2000-11-29T03:00:00.000Z", 导入人, true));
  it("已固定 → 导入改出订单（清固定）→ 撤回改回订单：fixedAt 不为空；同一步按导入写回（不是撤回）仍不固定", async () => {
    const id = await 项目({ phase: "订单", node: "生产备货", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000, fixedAt: new Date(Date.now() - 30 * 86400_000), fixedDeal: 100000, fixedBase: 80000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 5000 } });
    await 改(id, { stage: "首款到账", status: "OPEN" }); // 导入改出订单：清掉固定
    expect(提成固定了(await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } }))).toBe(false);
    await 改(id, { stage: "生产备货", status: "OPEN" }); // 非撤回（导入）改回订单：不固定
    expect((await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } })).fixedAt).toBeNull();
    await 改(id, { stage: "首款到账", status: "OPEN" });
    await 撤着改(id, { stage: "生产备货", status: "OPEN" }); // 撤回：按手动重新固定
    const c = await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } });
    expect(c.fixedAt).not.toBeNull();
    expect(c).toMatchObject({ fixedDeal: 100000, fixedBase: 80000 });
  });
  it("revert.ts 对每一笔撤回都给 是撤回，apply.ts 把它交给 改项目", async () => {
    const fs = await import("node:fs");
    expect(fs.readFileSync("src/lib/enterprise-import/revert.ts", "utf8")).toMatch(/这批\.是撤回 = true/);
    expect(fs.readFileSync("src/lib/enterprise-import/apply.ts", "utf8")).toMatch(/改项目\(tx, id, 改动, 现值, 现在, 批\?\.操作人, !!批\?\.是撤回\)/);
  });
});

describe("库里存旧名的项目（10-31 改名前，签约审批 = 合同审批）", () => {
  it("导入改到新节点：库里写新名，节点痕的 fromNode 记本套名（合同审批）、不记旧名", async () => {
    const id = await 项目({ phase: "商机", node: "签约审批" });
    await 改(id, { stage: "首款到账", status: "OPEN" });
    expect(await 项(id)).toMatchObject({ phase: "商机", node: "首款到账" });
    expect(await 痕们(id)).toEqual([expect.objectContaining({ kind: "node", fromNode: "合同审批", toNode: "首款到账" })]);
  });
  it("导入只把旧名对到同一个节点：不记节点痕、不写 node（库里仍是旧名）", async () => {
    const id = await 项目({ phase: "商机", node: "签约审批" });
    await 改(id, { stage: "合同审批", status: "OPEN" });
    expect((await 项(id)).node).toBe("签约审批");
    expect(await 痕们(id)).toEqual([]);
  });
});

describe("进订单的同时改金额 / 换负责人：导入不固定", () => {
  it("同一行里改了金额、换了负责人 → 固定的成交金额取新金额，比例取新负责人单设的那一套", async () => {
    const id = await 项目({ phase: "商机", node: "首款到账", amount: 100000 });
    await raw.entCommission.create({ data: { projectId: id, basePrice: 80000 } });
    await raw.setting.create({ data: { key: "entCommissionRatesByUser", value: JSON.stringify({ [丙]: { 底价比例: 11, 溢价比例: 44 } }) } });
    invalidateSettingsCache();
    await 改(id, { stage: "生产备货", status: "OPEN", amount: 200000, ownerId: 丙 });
    expect(await 项(id)).toMatchObject({ phase: "订单", ownerId: 丙, amount: 200000 });
    expect(await raw.entCommission.findUniqueOrThrow({ where: { projectId: id } })).toMatchObject({ fixedAt: null, fixedDeal: null, fixedTotal: null }); // 导入进订单不固定（E-692 ③①A）；换负责人 / 改金额照落
  });
});

describe("进公海 + 离开潜客培育：撤培育审计只记一条", () => {
  it("节点那次撤掉计划并记审计，进公海那次再撤是空的、不再记", async () => {
    const id = await 项目();
    await 造计划(id, 乙);
    await 改(id, { ownerId: null, stage: "线索验证", status: "OPEN" });
    expect(await 计划们(id)).toBe(0);
    expect(await raw.auditLog.count({ where: { summary: { contains: 撤培育计划话 } } })).toBe(1);
  });
});

describe("撤回「线索流失改回进行中」的导入：作废的待补不复原（与撤培育撤回不重建同一种刻意不对称）", () => {
  it("改回作废待补；撤回（改回线索流失）后结局回到线索流失，待补仍是作废", async () => {
    const id = await 项目({ node: "线索验证", result: "线索流失", closedAt: new Date(Date.now() - 30 * 86400_000) });
    const m = await raw.entLeadMakeup.create({ data: { userId: 乙, projectId: id } });
    await 改(id, { stage: "线索验证", status: "OPEN" });
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: m.id } })).voidAt).toBeInstanceOf(Date);
    await 改(id, { stage: "线索验证", status: "线索流失" });
    expect((await 项(id)).result).toBe("线索流失");
    expect((await raw.entLeadMakeup.findUniqueOrThrow({ where: { id: m.id } })).voidAt).toBeInstanceOf(Date);
  });
});

describe("same-result：只换负责人、不改节点", () => {
  it("A 换成 B：不记节点痕、不动节点；回收提醒跟着换人（已有的提醒引用同一条，不重复新建）", async () => {
    const id = await 项目({ phase: "线索", node: "线索验证", name: "换人项目" });
    const 提醒 = await raw.task.create({ data: { title: `${将回收提醒头("换人项目", "线索验证")}2026-12-01 会自动回到线索公海`, customerId: 客户, ownerId: 乙, done: false } });
    await 改(id, { ownerId: 丙 });
    expect(await 项(id)).toMatchObject({ ownerId: 丙, phase: "线索", node: "线索验证" });
    expect(await 痕们(id)).toEqual([]);
    const 们 = await raw.task.findMany({});
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ id: 提醒.id, ownerId: 丙 });
  });
});
