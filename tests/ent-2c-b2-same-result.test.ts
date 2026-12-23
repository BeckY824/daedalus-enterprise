/**
 * 2C 第 2 批「迁移前后结果一样」：判死（lead-verify）、市场分配进线索验证（market-assign-node）、合并项目的「挪」（project-merge）
 * 迁进收口 node-write.ts 之前，这份用例在迁移前的代码上先跑绿（期望值是迁移前跑出来的），迁完不改一个字照样绿。
 * 每处钉死：项目那几列、节点变更行（含留痕时刻、操作人、理由）、培育计划、补位、客户状态。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 销售初判, 市场复核 } from "@/lib/project/lead-verify";
import { 待补数们 } from "@/lib/enterprise/invalid-makeup";
import { 月份 } from "@/lib/enterprise/lead-assign";
import { 市场分配进线索验证, 市场分配进验证理由 } from "@/lib/enterprise/market-assign-node";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 培育计划来源 } from "@/lib/project/nurture-plan";

type 人 = { id: string; role: string; name?: string };
let 市场: 人, 乙: 人, 丙: 人;
let 客户: string;
let 序 = 0;

async function 建人(email: string, role: string, bizRole: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, role, name: email };
}
const 项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 乙.id, creatorId: 市场.id, phase: "线索", node: "线索验证", ...补 } })).id;
const 项 = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });
/** 节点变更行：去掉 id / projectId / at，按时间排 */
const 痕们 = async (projectId: string) =>
  (await raw.projectNodeLog.findMany({ where: { projectId }, orderBy: [{ at: "asc" }, { id: "asc" }] })).map(({ id: _i, projectId: _p, at: _a, ...余 }) => 余);
const 计划们 = (projectId: string) => raw.followPlan.count({ where: { projectId, autoBy: 培育计划来源, done: false } });
const 造计划 = (projectId: string, ownerId: string) =>
  raw.followPlan.create({ data: { ownerId, customerId: 客户, projectId, subject: "自动培育", plannedAt: new Date("2026-12-20T02:00:00Z"), autoBy: 培育计划来源, done: false } as never });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  市场 = await 建人("mkt", "SALES", "marketing_mgr");
  乙 = await 建人("yi", "SALES", "sales");
  丙 = await 建人("bing", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "甲联系人", phone: "13900001234", isPrimary: true } } } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("判死：结局、痕、补位一样", () => {
  it("市场复核判无效（占过名额）：线索流失 + closedAt、一行变更痕（节点不动、原因带无效原因）、记 1 个待补", async () => {
    const id = await 项目();
    await raw.entLeadAssign.create({ data: { projectId: id, toUserId: 乙.id, byUserId: 市场.id, month: 月份() } });
    expect((await 销售初判(乙, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" })).ok).toBe(true);
    expect(await 痕们(id)).toEqual([]); // 初判交复核，项目不动
    expect((await 市场复核(市场, id, false)).ok).toBe(true);
    const p = await 项(id);
    expect(p).toMatchObject({ phase: "线索", node: "线索验证", result: "线索流失", closedAt: expect.any(Date) });
    expect(await 痕们(id)).toEqual([
      expect.objectContaining({
        userId: 市场.id, fromPhase: "线索", fromNode: "线索验证", fromResult: null, toPhase: "线索", toNode: "线索验证", toResult: "线索流失",
        reason: expect.stringContaining("无效原因：联系方式无效；市场复核判无效"), categoryId: null, kind: "node",
      }),
    ]);
    expect((await 待补数们([乙.id])).get(乙.id)).toBe(1);
    expect(await raw.entLeadVerifyLog.count({ where: { projectId: id, step: "市场复核", verdict: "无效" } })).toBe(1);
  });

  it("创建人是销售的初判即终判：线索流失、一行痕、不记待补", async () => {
    const id = await 项目({ creatorId: 乙.id });
    expect((await 销售初判(乙, id, "无效", { invalidReason: "联系方式无效" })).ok).toBe(true);
    expect(await 项(id)).toMatchObject({ node: "线索验证", result: "线索流失", closedAt: expect.any(Date) });
    const 痕 = await 痕们(id);
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ userId: 乙.id, toResult: "线索流失", reason: "无效原因：联系方式无效；负责人判无效（项目是销售建的，负责人判的就是最终结果）" });
    expect((await 待补数们([乙.id])).get(乙.id) ?? 0).toBe(0);
  });
});

describe("市场分配进线索验证：批量写节点、痕、撤培育计划一样", () => {
  it("两个在潜客培育的进线索验证（各一行痕、各撤自动培育计划）；有结局的、已在验证的、别人的不动", async () => {
    const a = await 项目({ node: "潜客培育" });
    const b = await 项目({ node: "潜客培育" });
    const 有结局 = await 项目({ node: "潜客培育", result: "线索流失" });
    const 已在验证 = await 项目({ node: "线索验证" });
    const 别人的 = await 项目({ node: "潜客培育", ownerId: 丙.id });
    await 造计划(a, 乙.id); await 造计划(b, 乙.id);
    const 推 = await prisma.$transaction((tx) => 市场分配进线索验证(tx, [a, b, 有结局, 已在验证, 别人的, null], 乙.id, 市场.id));
    expect([...推].sort()).toEqual([a, b].sort());
    for (const id of [a, b]) {
      expect(await 项(id)).toMatchObject({ phase: "线索", node: "线索验证", result: null });
      expect(await 痕们(id)).toEqual([expect.objectContaining({ userId: 市场.id, kind: "node", reason: 市场分配进验证理由, fromPhase: "线索", fromNode: "潜客培育", fromResult: null, toPhase: "线索", toNode: "线索验证", toResult: null })]);
      expect(await 计划们(id)).toBe(0);
    }
    expect((await 项(有结局)).node).toBe("潜客培育");
    expect((await 项(已在验证)).node).toBe("线索验证");
    expect((await 项(别人的)).node).toBe("潜客培育");
    for (const id of [有结局, 已在验证, 别人的]) expect(await 痕们(id)).toEqual([]);
  });
});

describe("合并项目的挪：被并方结局、痕（用合并那一刻）、培育计划、补位一样", () => {
  const 并 = async (a: string, b: string, 现在: Date) => {
    const r = await 执行项目合并(prisma, a, b, 乙 as never, { 已核未开票: true, 现在 });
    if (!r.ok) throw new Error(r.error);
  };
  it("A 在潜客培育：B 的自动培育计划改指 A；B 结束为重复线索，痕的时刻 = 合并时刻，不记待补", async () => {
    const a = await 项目({ node: "潜客培育" });
    const b = await 项目({ node: "潜客培育" });
    await 造计划(b, 乙.id);
    const 现在 = new Date("2026-11-29T03:00:00.000Z");
    await 并(a, b, 现在);
    const B = await 项(b);
    expect(B).toMatchObject({ phase: "线索", node: "潜客培育", result: "线索流失" });
    expect(B.closedAt?.toISOString()).toBe(现在.toISOString());
    const 痕 = await raw.projectNodeLog.findMany({ where: { projectId: b } });
    expect(痕).toHaveLength(1);
    expect(痕[0].at.toISOString()).toBe(现在.toISOString());
    expect(痕[0]).toMatchObject({ userId: 乙.id, fromNode: "潜客培育", toNode: "潜客培育", fromResult: null, toResult: "线索流失", kind: "node" });
    expect(痕[0].reason).toContain("无效原因：");
    expect(痕[0].reason).toContain(`并入「${(await 项(a)).name}」`);
    expect(await 计划们(b)).toBe(0);
    expect(await 计划们(a)).toBe(1);
    expect(await raw.entLeadMakeup.count()).toBe(0);
    expect(await 痕们(a)).toEqual([]);
  });
  it("A 不在潜客培育：B 的自动培育计划撤掉", async () => {
    const a = await 项目({ node: "线索验证" });
    const b = await 项目({ node: "潜客培育" });
    await 造计划(b, 乙.id);
    await 并(a, b, new Date("2026-11-29T03:00:00.000Z"));
    expect(await 计划们(b)).toBe(0);
    expect(await 计划们(a)).toBe(0);
    expect((await 项(b)).result).toBe("线索流失");
    expect(await raw.projectNodeLog.count({ where: { projectId: b } })).toBe(1);
  });
});
