/** AI 建议卡「有用 / 没用」埋点（T-0209）：只记一条操作日志，种类、取值都要验 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 记有用, 是卡种类 } from "@/lib/ai-feedback";

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("记有用", () => {
  it("有用 / 没用各记一条 ai_helpful，entityId 是卡种类，明细只有布尔", async () => {
    const u = { id: "u1", name: "销售甲" };
    expect(await 记有用(u, "add_followup", true)).toBe(true);
    expect(await 记有用(u, "add_followup", false)).toBe(true);
    const rows = await prisma.auditLog.findMany({ where: { action: "ai_helpful" }, orderBy: { at: "asc" } });
    expect(rows.map((r) => [r.entityId, r.detail])).toEqual([["add_followup", '{"有用":true}'], ["add_followup", '{"有用":false}']]);
  });
  it("种类乱写或取值不是布尔：不记", async () => {
    const u = { id: "u1", name: "销售甲" };
    expect(await 记有用(u, "../x", true)).toBe(false);
    expect(await 记有用(u, "set_status", "yes")).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "ai_helpful" } })).toBe(0);
    expect(是卡种类("add_lead")).toBe(true);
    expect(是卡种类("A-b")).toBe(false);
  });
});
