/**
 * E-822：历史导入隐藏批（Project.historyHideAt 非空）不进任何过程指标（客户 E-817 定）。
 *
 * - 不进统计 显式带 historyHideAt: null：造 source 为空、只带隐藏标记的结束项目，数据页一段 / 现在不计（证明不是只靠 source）；
 * - 「已排除历史导入 N 个项目」的 N 现算（没进回收站的带标记项目），0 不显示，文字一处定义；
 * - 首页 AI 按结局分组 / 筛结局时带这句，没标记时不带；
 * - 业绩口径（转订单留痕、成功交付金额）不动。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 项目现在, 项目一段 } from "../src/app/(app)/overview/project-stats";
import { 不进统计, 已排除历史导入字, 历史分析来源, 留痕不算历史分析 } from "@/lib/project/system-created";
import { 数已排除历史导入 } from "@/lib/enterprise/history-hide";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 编译, 校验规格 } from "@/lib/agent/query";

let 王: { id: string }, 客户: { id: string };
const H = new Date("2026-12-04T00:28:02.000Z");
const 本月 = () => { const n = new Date(); return { from: new Date(n.getFullYear(), n.getMonth(), 1), to: new Date(n.getFullYear(), n.getMonth() + 1, 0, 23, 59, 59, 999), 中 : new Date(n.getFullYear(), n.getMonth(), 2, 10) }; };

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户.id, creatorId: 王.id, ownerId: 王.id, phase: "线索", node: "潜客培育", ...o } as never });
}

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "甲", role: "SALES" } });
  客户 = await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 王.id } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => void (await prisma.$disconnect()));

describe("不进统计 显式带隐藏标记条件", () => {
  it("条件里有 historyHideAt: null，原 source 条件还在", () => {
    expect(不进统计.AND).toContainEqual({ historyHideAt: null });
    expect(JSON.stringify(不进统计)).toContain(历史分析来源);
  });
  it("AI 通用查询项目表、挂在项目下的表都带上同一个条件", () => {
    expect((编译(校验规格({ 表: "项目", 条件: [] })).where as { AND: unknown[] }).AND).toContainEqual(不进统计);
  });
  it("业绩用的留痕条件没动（不含隐藏标记条件）", () => {
    expect(JSON.stringify(留痕不算历史分析)).not.toContain("historyHideAt");
  });
});

describe("数据页：隐藏批的结束项目不计", () => {
  it("一段：流失 / 丢单只算没标记的，标记的（含 source 为空的）都不算", async () => {
    const m = 本月();
    await 建({ name: "正常流失", result: "线索流失", closedAt: m.中 });
    await 建({ name: "正常丢单", phase: "商机", node: "明确需求", result: "丢单", closedAt: m.中 });
    await 建({ name: "隐藏流失无来源", result: "线索流失", closedAt: m.中, historyHideAt: H });
    await 建({ name: "隐藏丢单无来源", phase: "商机", node: "明确需求", result: "丢单", closedAt: m.中, historyHideAt: H });
    await 建({ name: "隐藏流失历史分析", result: "线索流失", closedAt: m.中, historyHideAt: H, source: 历史分析来源 });
    const 数 = await 项目一段(m.from, m.to, "day", "CNY");
    expect(数.合计.线索流失).toBe(1);
    expect(数.合计.丢单).toBe(1);
  });

  it("现在：结局分布不含带标记的", async () => {
    await 建({ name: "正常流失", result: "线索流失", closedAt: new Date() });
    await 建({ name: "隐藏流失", result: "线索流失", closedAt: new Date(), historyHideAt: H });
    await 建({ name: "隐藏丢单", phase: "商机", node: "明确需求", result: "丢单", closedAt: new Date(), historyHideAt: H });
    const 数 = await 项目现在("CNY");
    expect(数.结局.find((r) => r.result === "线索流失")?.count).toBe(1);
    expect(数.结局.find((r) => r.result === "丢单")?.count ?? 0).toBe(0);
  });

  it("业绩不动：带标记项目的转订单留痕照旧进一段的转订单", async () => {
    const m = 本月();
    const p = await 建({ name: "隐藏订单", phase: "订单", node: "生产备货", historyHideAt: H, createdAt: new Date("2020-01-01") });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 王.id, fromPhase: "商机", fromNode: "首款支付", toPhase: "订单", toNode: "生产备货", at: m.中 } });
    expect((await 项目一段(m.from, m.to, "day", "CNY")).合计.转订单).toBe(1);
  });
});

describe("已排除历史导入 N", () => {
  it("N 现算：带标记的、没进回收站的；0 时没有文字", async () => {
    expect(await 数已排除历史导入()).toBe(0);
    expect(已排除历史导入字(0)).toBeNull();
    await 建({ name: "a", historyHideAt: H });
    await 建({ name: "b", historyHideAt: H, result: "线索流失", closedAt: new Date() });
    await 建({ name: "c" });
    await 建({ name: "d", historyHideAt: H, deletedAt: new Date() });
    expect(await 数已排除历史导入()).toBe(2);
    expect(已排除历史导入字(2)).toBe("已排除历史导入 2 个项目");
    expect(已排除历史导入字(61628)).toBe("已排除历史导入 61,628 个项目");
  });
});

describe("首页 AI：丢单 / 流失带这句", () => {
  const 问 = (args: Record<string, unknown>) =>
    TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: 王.id, userName: "甲", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never);

  it("按结局分组：有标记时答案带一句，且计数不含它们", async () => {
    await 建({ name: "正常流失", result: "线索流失", closedAt: new Date() });
    await 建({ name: "隐藏流失", result: "线索流失", closedAt: new Date(), historyHideAt: H });
    const r = await 问({ 表: "项目", 条件: [], 分组: "结局" });
    expect(r.summary).toContain("已排除历史导入 1 个项目");
    expect(JSON.stringify(r.data)).toContain("已排除历史导入 1 个项目");
    expect((r.data as { 总数: number }).总数).toBe(1);
  });
  it("没有标记 / 问的不是结局：不带", async () => {
    await 建({ name: "正常流失", result: "线索流失", closedAt: new Date() });
    expect((await 问({ 表: "项目", 条件: [], 分组: "结局" })).summary).not.toContain("已排除历史导入");
    await 建({ name: "隐藏", historyHideAt: H });
    expect((await 问({ 表: "项目", 条件: [], 只计数: true })).summary).not.toContain("已排除历史导入");
  });
});
