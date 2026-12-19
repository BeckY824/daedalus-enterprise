/**
 * T-0563 联动 D：首页 AI 跟进计划建议卡在企业版项目模式里写到项目的下一步。
 * 0 / 1 / 3 个进行中项目、公海项目、已结局项目；多项目默认选最近到期、可改选；他人项目 / 非进行中项目被服务端拒；无权限角色拒。
 * 时钟注入 T0（固定毫秒常量），号码 138 0000 段，数据编造。真 AI 接口留给 3703 实操。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 计划可选项目 } from "@/app/(app)/dashboard/plan-target-actions";
import { 默认落点项目 } from "@/lib/agent/plan-to-project";
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { buildProposal } from "@/lib/agent/proposals";

afterAll(() => prisma.$disconnect());
const T0 = 1_700_000_000_000;
const 天 = 86_400_000;
const 日 = (n: number) => new Date(T0 + n * 天 + 8 * 3600_000).toISOString().slice(0, 10);
let 我: string, 他: string, 观察: string, 客户: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 序 = 0;
const 卡 = (补: Record<string, unknown> = {}) => ({
  id: `p${++序}`, kind: "add_plan" as const, customerId: 客户, customerName: "编造公司", reason: "测试",
  subject: "确认报价细节", plannedAt: 日(3), method: "电话沟通", ...补,
});
const 项目 = (name: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "需求确认", ...补 } as never });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  await 人("boss", "director");
  我 = await 人("yi", "sales", "内贸");
  他 = await 人("bing", "sales", "内贸");
  观察 = await 人("fin", "finance");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  当(我);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 取 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { nextStepAt: true, nextStepText: true } });
const 计划数 = () => prisma.followPlan.count({ where: { customerId: 客户 } });

describe("AI 跟进计划卡 · 落点", () => {
  it("0 个进行中项目：照旧写客户跟进计划", async () => {
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true });
    expect(await 计划数()).toBe(1);
  });
  it("1 个进行中项目：写到项目下一步（时间 + 文字），不另建客户计划", async () => {
    const p = await 项目("甲项目");
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true, 项目: p.id });
    const 后 = await 取(p.id);
    expect(后.nextStepText).toBe("确认报价细节");
    expect(后.nextStepAt?.toISOString().slice(0, 10)).toBe(日(3));
    expect(await 计划数()).toBe(0);
  });
  it("3 个进行中项目：不带选择 = 默认下一步最近到期的；带选择 = 写选的", async () => {
    const a = await 项目("甲", { nextStepAt: new Date(T0 + 9 * 天) });
    const b = await 项目("乙", { nextStepAt: new Date(T0 + 2 * 天) });
    const c = await 项目("丙", { nextStepAt: new Date(T0 + 5 * 天) });
    expect((await 计划可选项目(客户))).toMatchObject({ ok: true, 默认: b.id });
    await applyProposal(卡() as never);
    expect((await 取(b.id)).nextStepText).toBe("确认报价细节");
    expect((await 取(a.id)).nextStepText).toBeNull();
    await applyProposal(卡({ projectId: c.id, subject: "改选丙" }) as never);
    expect((await 取(c.id)).nextStepText).toBe("改选丙");
    expect((await 取(a.id)).nextStepText).toBeNull();
  });
  it("默认选：都没有下一步选最近更新的", () => {
    const m = (id: string, 刻: number) => ({ id, name: id, nextStepAt: null, nextStepText: null, updatedAt: new Date(刻) });
    expect(默认落点项目([m("x", T0), m("y", T0 + 天), m("z", T0 - 天)])).toBe("y");
    expect(默认落点项目([])).toBeNull();
  });
  it("公海项目 / 已结局项目：不算进行中，照旧写客户跟进计划", async () => {
    await 项目("海里", { pooledAt: new Date(T0) });
    await 项目("已丢", { result: "丢单" });
    const r = await applyProposal(卡() as never);
    expect(r).toMatchObject({ ok: true });
    expect(await 计划数()).toBe(1);
  });
  it("选了别人客户的项目 / 公海 / 已结局项目：服务端拒，什么都不写", async () => {
    await 项目("自己的");
    const 别客 = await prisma.customer.create({ data: { name: "别家", phone: "13800000002", salesOwnerId: 我 } });
    const 别 = await prisma.project.create({ data: { name: "别家项目", customerId: 别客.id, ownerId: 我, creatorId: 我, phase: "商机", node: "需求确认" } as never });
    const 海 = await 项目("海里", { pooledAt: new Date(T0) });
    const 丢 = await 项目("已丢", { result: "丢单" });
    for (const id of [别.id, 海.id, 丢.id]) {
      const r = await applyProposal(卡({ projectId: id }) as never);
      expect(r).toMatchObject({ ok: false });
    }
    expect((await 取(别.id)).nextStepText).toBeNull();
    expect(await 计划数()).toBe(0);
  });
  it("别人负责的项目：服务端拒（无写权限），不退回写客户计划", async () => {
    const p = await 项目("他的项目", { ownerId: 他 });
    const r = await applyProposal(卡({ projectId: p.id }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((await 取(p.id)).nextStepText).toBeNull();
    const r2 = await applyProposal(卡() as never);
    expect(r2).toMatchObject({ ok: false });
    expect(await 计划数()).toBe(0);
  });
  it("无权限角色（财务）：拒，项目不动", async () => {
    const p = await 项目("甲");
    当(观察);
    const r = await applyProposal(卡({ projectId: p.id }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((await 取(p.id)).nextStepText).toBeNull();
  });
  it("计划可选项目只给我能写的进行中项目", async () => {
    const a = await 项目("甲");
    await 项目("他的", { ownerId: 他 });
    await 项目("已丢", { result: "丢单" });
    const r = await 计划可选项目(客户);
    expect(r).toMatchObject({ ok: true, 项目们: [{ id: a.id, name: "甲" }] });
  });
  it("早于今天的时间拒（北京日界）", async () => {
    await 项目("甲");
    const r = await applyProposal(卡({ plannedAt: 日(-2) }) as never);
    expect(r).toMatchObject({ ok: false });
  });
});

describe("相对日期按北京日界解析（D15，注入时钟）", () => {
  it("今天 / 明天 / 周X / 下周X / 下下周X", () => {
    const 今 = new Date(T0);
    expect(解析相对日期("今天", 今)).toBe(日(0));
    expect(解析相对日期("明天", 今)).toBe(日(1));
    expect(解析相对日期("后天", 今)).toBe(日(2));
    const 周 = (n: string) => new Date(解析相对日期(n, 今)! + "T00:00:00Z").getUTCDay();
    expect(周("下周三")).toBe(3);
    const 差 = (n: string) => (new Date(解析相对日期(n, 今)! + "T00:00:00Z").getTime() - new Date(日(0) + "T00:00:00Z").getTime()) / 天;
    expect(差("下周三")).toBeGreaterThan(0);
    expect(差("下周三")).toBeLessThanOrEqual(13);
    expect(差("下下周三") - 差("下周三")).toBe(7);
    expect(解析相对日期("随便", 今)).toBeNull();
  });
  it("日界按北京：UTC 傍晚已是北京次日", () => {
    const 零点 = T0 - (T0 % 天); // 某个 UTC 零点
    const 傍晚 = new Date(零点 + 18 * 3600_000); // 北京已是次日 02:00
    expect(解析相对日期("今天", 傍晚)).toBe(new Date(零点 + 天).toISOString().slice(0, 10));
  });
  it("buildProposal 认「下周三」并带 projectId", () => {
    const r = buildProposal("p", "add_plan", { id: "c", name: "x" }, { reason: "r", plannedAt: "下周三", subject: "s", method: "电话沟通", projectId: "pj" }, { sources: [], fields: [], grades: [] } as never, new Date(T0));
    expect(r).toMatchObject({ ok: true, proposal: { projectId: "pj", plannedAt: 解析相对日期("下周三", new Date(T0)) } });
  });
});
