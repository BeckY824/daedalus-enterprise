/**
 * T-0854 改项目节点 / 看板推进预检 的外层整次计时：每次记一行（步名、毫秒、入口、从、到、成败、项目编号），不设门槛；
 * 不带客户名、项目名、人名、金额；记日志失败、钟坏了不影响保存。计时器和输出口全是注入的；测试数据都是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "编造销售乙", email: "yi", role: "SALES", title: "", avatar: null }, 刷新坏: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => { if (mocks.刷新坏) throw new Error("刷新坏了"); }, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 改项目节点, 看板推进预检 } from "@/app/(app)/projects/actions";
import { 计整次, 设计时注入, type 整次记录 } from "@/lib/project/step-timing";

let 乙 = "", 客户 = "";
let 钟 = 0;
const 行们: 整次记录[] = [];
const 注入 = (整次输出: (r: 整次记录) => void = (r) => { 行们.push(r); }) => { 钟 = 0; 设计时注入({ 计时器: () => (钟 += 7), 输出: () => {}, 整次输出 }); };
const 建 = (补: object = {}) => prisma.project.create({ data: { name: "编造项目丁", customerId: 客户, ownerId: 乙, creatorId: 乙, amount: 987654, phase: "线索", node: "潜客培育", ...补 } });
const 必填 = (开: boolean) => setSetting("orgRules", { ...默认组织规则, 节点推进: { 开, 必填: { 潜客培育: ["项目级别"] } } });
const 去验证 = { phase: "线索", node: "线索验证", result: null };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  乙 = (await prisma.user.create({ data: { email: "yi", name: "编造销售乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: 乙 }; mocks.刷新坏 = false;
  客户 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13800000003", salesOwnerId: 乙 } })).id;
  行们.length = 0; 注入();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); 设计时注入(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("计整次（纯）", () => {
  const 头 = { 步名: "改项目节点" as const, projectId: "p1", 入口: "完成节点" as const, 到: 去验证 };
  it("再快也记；成 / 被拦 / 没变 / 抛错分得开；返回值、抛的错都是原来那个", async () => {
    设计时注入({ 计时器: () => 0, 整次输出: (r) => 行们.push(r) });
    const 成 = { ok: true, 变了: true };
    expect(await 计整次(头, async (记从) => { 记从({ phase: "线索", node: "潜客培育" }); return 成; })).toBe(成);
    expect(行们).toEqual([{ 事件: "改节点整次", 步名: "改项目节点", 毫秒: 0, 入口: "完成节点", 从: "线索·潜客培育", 到: "线索·线索验证", 成败: "成", projectId: "p1" }]);
    await 计整次(头, async () => ({ ok: false, error: "x" }));
    await 计整次(头, async () => ({ ok: true }));
    await 计整次({ ...头, 步名: "看板推进预检" }, async () => ({ ok: true, 还差: [] }));
    await 计整次({ ...头, 步名: "看板推进预检" }, async () => ({ ok: true, 还差: ["编造项"] }));
    const 错 = new Error("编造的错");
    expect(await 计整次(头, async () => { throw 错; }).then(() => null, (e: unknown) => e)).toBe(错);
    expect(行们.map((r) => r.成败)).toEqual(["成", "被拦", "没变", "成", "被拦", "抛错"]);
    expect(行们[1].从).toBe("没读到");
    // 送市场复核 / 总管理终判：节点没动，单独写「送复核」；销售自己建的当场结束，照旧是「成」
    行们.length = 0;
    for (const x of [{ 送复核: "市场复核" }, { 送复核: "总管理终判" }, { 已结束: true }]) await 计整次(头, async () => ({ ok: true, 变了: true, ...x }));
    expect(行们.map((r) => r.成败)).toEqual(["送复核", "送复核", "成"]);
  });
  it("界面交上来的乱字不进日志：不认识的阶段、节点、结局写「其他」，编号不像编号的写空", async () => {
    await 计整次({ ...头, projectId: "编造客户丙 138", 到: { phase: "编造客户丙", node: "编造项目丁", result: "987654" } }, async (记从) => { 记从({ phase: "订单", node: "尾款结算", result: "交付结清" }); return { ok: false }; });
    await 计整次({ ...头, 到: null }, async () => ({ ok: false }));
    expect(行们[0]).toMatchObject({ 从: "订单·尾款结算（交付结清）", 到: "其他·其他（其他）", projectId: "" });
    expect(行们[1].到).toBe("没读到");
    expect(JSON.stringify(行们)).not.toMatch(/编造|138|987654/);
  });
  it("钟坏了、输出口坏了：结果照常回", async () => {
    设计时注入({ 计时器: () => { throw new Error("钟坏了"); }, 整次输出: (r) => 行们.push(r) });
    expect(await 计整次(头, async () => 42)).toBe(42);
    设计时注入({ 整次输出: () => { throw new Error("日志坏了"); } });
    expect(await 计整次(头, async () => 42)).toBe(42);
  });
  it("默认打到服务日志：一行、开头固定，好按关键词取", async () => {
    设计时注入({ 计时器: () => 0 });
    const 打 = vi.spyOn(console, "warn").mockImplementation(() => {});
    await 计整次(头, async () => ({ ok: true, 变了: true }));
    expect(打).toHaveBeenCalledTimes(1);
    expect(String(打.mock.calls[0][0])).toMatch(/^\[改节点整次\] \{.*\}$/);
  });
});

describe("两个动作各记一行", () => {
  it("预检被拦、真推被拦、补齐后预检放行、推成、撤销：入口、从到、成败都对，不带业务内容", async () => {
    await 必填(true);
    const p = await 建();
    expect(await 看板推进预检(p.id, 去验证)).toEqual({ ok: true, 还差: ["项目级别"] });
    expect(await 改项目节点(p.id, 去验证, null, null, "完成节点")).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: p.id }, data: { level: "A" } });
    expect(await 看板推进预检(p.id, 去验证, "完成节点")).toEqual({ ok: true, 还差: [] });
    expect(await 改项目节点(p.id, 去验证, null, null, "看板拖动")).toMatchObject({ ok: true, 变了: true });
    expect(await 改项目节点(p.id, { phase: "线索", node: "潜客培育", result: null }, null, { 期望在: 去验证 })).toMatchObject({ ok: true, 变了: true });
    const 培 = "线索·潜客培育", 验 = "线索·线索验证";
    expect(行们.map((r) => [r.步名, r.入口, r.从, r.到, r.成败])).toEqual([
      ["看板推进预检", "看板拖动", 培, 验, "被拦"],
      ["改项目节点", "完成节点", 培, 验, "被拦"],
      ["看板推进预检", "完成节点", 培, 验, "成"],
      ["改项目节点", "看板拖动", 培, 验, "成"],
      ["改项目节点", "其他", 验, 培, "成"],
    ]);
    for (const r of 行们) {
      expect(Object.keys(r).sort()).toEqual(["projectId", "事件", "从", "到", "入口", "成败", "步名", "毫秒"].sort());
      expect(r.毫秒).toBeGreaterThan(0);
      expect(r.projectId).toBe(p.id);
    }
    expect(JSON.stringify(行们)).not.toMatch(/编造|13800000003|987654|项目级别/);
  });
  it("日志坏了照样落库、只落一次；收尾抛错记「抛错」，错照抛", async () => {
    await 必填(false);
    const p = await 建(); 注入(() => { throw new Error("日志坏了"); });
    expect(await 改项目节点(p.id, 去验证, null, null, "完成节点")).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("线索验证");
    expect(await prisma.projectNodeLog.count({ where: { projectId: p.id } })).toBe(1);
    const q = await 建(); 注入(); mocks.刷新坏 = true;
    await expect(改项目节点(q.id, 去验证, null, null, "完成节点")).rejects.toThrow("刷新坏了");
    expect(行们.map((r) => [r.从, r.成败])).toEqual([["线索·潜客培育", "抛错"]]);
  });
});
