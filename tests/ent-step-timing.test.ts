/**
 * T-0722 改节点分段计时：单步 >= 500ms 才记一行结构化日志（步名、毫秒、projectId），快步不记，不带业务内容；不改结果。
 * 计时器和输出口全是注入的，不依赖真实时间；测试数据都是编的。
 */
import { afterAll, describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改节点 } from "@/lib/project/db";
import { 计步, 设计时注入, 慢步毫秒, type 慢步记录 } from "@/lib/project/step-timing";
import { invalidateSettingsCache } from "@/lib/settings";

let 乙: { id: string; name: string; role: string };
let 客户: string;
const 行们: 慢步记录[] = [];
/** 每次读计时器前进 步长 毫秒：没嵌套的一步 = 起止两次读 = 耗时恰好 步长；有嵌套的外层步更大（读得更多）；步长 0 = 钟不走 */
let 钟 = 0;
const 注入 = (步长: number) => { 钟 = 0; 设计时注入({ 计时器: () => { const v = 钟; 钟 += 步长; return v; }, 输出: (r) => 行们.push(r) }); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  行们.length = 0;
  const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13800000003", salesOwnerId: 乙.id } })).id;
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { vi.unstubAllEnvs(); 设计时注入(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("计步（纯）", () => {
  it("边界：499 不记、500 记、501 记；返回值原样", async () => {
    for (const [耗时, 该记] of [[慢步毫秒 - 1, false], [慢步毫秒, true], [慢步毫秒 + 1, true]] as const) {
      行们.length = 0; 注入(耗时);
      expect(await 计步("某步", "p1", async () => 42), `耗时 ${耗时}`).toBe(42);
      expect(行们.length, `耗时 ${耗时} 期望${该记 ? "记" : "不记"}一行，实际 ${JSON.stringify(行们)}`).toBe(该记 ? 1 : 0);
      if (该记) expect(行们[0]).toEqual({ 事件: "改节点慢步", 步名: "某步", 毫秒: 耗时, projectId: "p1" });
    }
  });
  it("步抛错：照抛、慢也记", async () => {
    注入(900);
    await expect(计步("坏步", "p2", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(行们).toEqual([{ 事件: "改节点慢步", 步名: "坏步", 毫秒: 900, projectId: "p2" }]);
  });
  it("输出口自己抛错也不影响业务", async () => {
    设计时注入({ 计时器: (() => { let t = 0; return () => (t += 1000); })(), 输出: () => { throw new Error("日志坏了"); } });
    expect(await 计步("某步", "p3", async () => "ok")).toBe("ok");
  });
});

describe("改节点事务内各步", () => {
  const 点交付 = (id: string) => 改节点(乙, id, { phase: "订单", node: "尾款结算", result: "交付结清" });
  const 建 = () => prisma.project.create({ data: { name: "编造订单丙", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true } });
  it("每步都慢：记下事务里各步，只有四个字段，不含项目名 / 客户名 / 号码；结果照常落库", async () => {
    const p = await 建(); 注入(600);
    expect(await 点交付(p.id)).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).result).toBe("交付结清");
    const 步名们 = 行们.map((r) => r.步名);
    for (const 要 of ["读项目", "被并项目拦", "等复核拦", "改项目节点", "改项目节点·写项目", "改项目节点·写节点变更"]) expect(步名们, `缺步 ${要}，实际 ${步名们.join("、")}`).toContain(要);
    for (const r of 行们) {
      expect(Object.keys(r).sort(), JSON.stringify(r)).toEqual(["projectId", "事件", "步名", "毫秒"]);
      expect(r.projectId).toBe(p.id);
      expect(r.毫秒, JSON.stringify(r)).toBeGreaterThanOrEqual(600);
    }
    const 整串 = JSON.stringify(行们);
    for (const 业务 of ["编造订单丙", "编造客户丙", "13800000003", "乙"]) expect(整串, `不该带业务内容 ${业务}`).not.toContain(业务);
  });
  it("每步都快（钟不走）：一行都不记；结果照常", async () => {
    const p = await 建(); 注入(0);
    expect(await 点交付(p.id)).toMatchObject({ ok: true, 变了: true });
    expect(行们, `快步不该记，实际 ${JSON.stringify(行们)}`).toEqual([]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).result).toBe("交付结清");
  });
});
