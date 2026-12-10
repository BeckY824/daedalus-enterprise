/** AI 建议卡「有用 / 没用」埋点（T-0209）：只记一条操作日志，种类、取值都要验 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 记有用, 是卡种类, 是卡标识, 汇总信号, 新客户卡尾 } from "@/lib/ai-feedback";

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("记有用", () => {
  it("有用 / 没用各记一条 ai_helpful，entityId 是卡种类，明细只有布尔", async () => {
    const u = { id: "u1", name: "销售甲" };
    expect(await 记有用(u, "add_followup", true, "c-1")).toBe(true);
    expect(await 记有用(u, "add_followup", false, "c-2")).toBe(true);
    const rows = await prisma.auditLog.findMany({ where: { action: "ai_helpful" }, orderBy: { at: "asc" } });
    expect(rows.map((r) => [r.entityId, r.detail])).toEqual([["add_followup", '{"有用":true,"卡":"c-1"}'], ["add_followup", '{"有用":false,"卡":"c-2"}']]);
  });
  it("种类乱写或取值不是布尔：不记", async () => {
    const u = { id: "u1", name: "销售甲" };
    expect(await 记有用(u, "../x", true, "c-1")).toBe(false);
    expect(await 记有用(u, "set_status", "yes", "c-1")).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "ai_helpful" } })).toBe(0);
    expect(await 记有用(u, "set_status", true, "含 空格")).toBe(false);
    expect(await 记有用(u, "set_status", true, undefined)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "ai_helpful" } })).toBe(0);
    expect(是卡种类("add_lead")).toBe(true);
    expect(是卡种类("A-b")).toBe(false);
  });
  it("同人同卡记两次只算一条，改成最新选择；换人、换卡各记各的", async () => {
    const u = { id: "u1", name: "销售甲" };
    const v = { id: "u2", name: "销售乙" };
    await 记有用(u, "add_followup", true, "add_followup-1-x");
    await 记有用(u, "add_followup", true, "add_followup-1-x");
    await 记有用(u, "add_followup", false, "add_followup-1-x");
    expect(await prisma.auditLog.count({ where: { action: "ai_helpful", userId: "u1" } })).toBe(1);
    const 行 = await prisma.auditLog.findFirst({ where: { action: "ai_helpful", userId: "u1" } });
    expect(行?.detail).toBe('{"有用":false,"卡":"add_followup-1-x"}');
    await 记有用(v, "add_followup", true, "add_followup-1-x");
    await 记有用(u, "add_followup", true, "add_followup-2-x");
    expect(await prisma.auditLog.count({ where: { action: "ai_helpful" } })).toBe(3);
  });
  it("同卡再次反馈：at 更新为本次时刻（注入时钟）", async () => {
    const u = { id: "u1", name: "销售甲" };
    const 一 = new Date(1_000_000_000_000);
    const 二 = new Date(1_000_000_000_000 + 3_600_000);
    await 记有用(u, "add_followup", true, "add_followup-1-x", 一);
    await prisma.auditLog.updateMany({ where: { action: "ai_helpful" }, data: { at: 一 } });
    await 记有用(u, "add_followup", false, "add_followup-1-x", 二);
    const 行 = await prisma.auditLog.findMany({ where: { action: "ai_helpful" } });
    expect(行).toHaveLength(1);
    expect(行[0].at.getTime()).toBe(二.getTime());
  });
  it("卡标识只收 ASCII 安全字符：含中文 / 空格 / 引号 / 超长：拒", () => {
    expect(是卡标识("add_followup-1-c1x:new.2")).toBe(true);
    expect(是卡标识("add_followup-0-某某公司")).toBe(false);
    expect(是卡标识("a b")).toBe(false);
    expect(是卡标识('a"b')).toBe(false);
    expect(是卡标识("a".repeat(81))).toBe(false);
  });
  it("新客户卡尾：名字含括号 / 空格 / 全角 / 中文都得 ASCII 标识且点有用能记上；同名同标识、异名异标识", async () => {
    for (const 名 of ["某某（上海）有限公司", "A B & C·D、E", "ＡＢＣ　全角", "张三"]) {
      const 卡 = `create_customer-0-${新客户卡尾(名)}`;
      expect(是卡标识(卡)).toBe(true);
      expect(新客户卡尾(名)).toBe(新客户卡尾(名));
      expect(await 记有用({ id: "u9", name: "销售甲" } as never, "create_customer", true, 卡)).toBe(true);
    }
    expect(新客户卡尾("张三")).not.toBe(新客户卡尾("李四"));
    const 行们 = await prisma.auditLog.findMany({ where: { userId: "u9", action: "ai_helpful" } });
    expect(行们).toHaveLength(4);
    await 记有用({ id: "u9", name: "销售甲" } as never, "create_customer", false, `create_customer-0-${新客户卡尾("张三")}`);
    expect(await prisma.auditLog.count({ where: { userId: "u9", action: "ai_helpful" } })).toBe(4);
  });
  it("采纳与有用按同一张卡对上：同 kind、同「卡」", async () => {
    const u = { id: "u1", name: "销售甲" };
    await prisma.auditLog.create({ data: { userId: "u1", userName: "销售甲", action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: "x", detail: JSON.stringify({ 卡: "add_followup-1-x" }) } });
    await 记有用(u, "add_followup", true, "add_followup-1-x");
    const 行们 = await prisma.auditLog.findMany({ where: { action: { in: ["ai_apply", "ai_helpful"] } } });
    expect(new Set(行们.map((r) => r.entityId))).toEqual(new Set(["add_followup"]));
    expect(new Set(行们.map((r) => (JSON.parse(r.detail!) as { 卡: string }).卡))).toEqual(new Set(["add_followup-1-x"]));
    expect(汇总信号(行们)).toEqual({ add_followup: { 采纳: 1, 有用: 1, 没用: 0 } });
  });
});
