/** T-1373 首审三条：改回改去要真写、没日子的下一步不丢、核对后被改不顶掉。时钟固定注入。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

const 插 = vi.hoisted(() => ({ f: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/agent/plan-reschedule", async (原) => { const m = await 原<typeof import("@/lib/agent/plan-reschedule")>(); return { ...m, 下一步给看: async (...a: Parameters<typeof m.下一步给看>) => { const r = await m.下一步给看(...a); const f = 插.f; 插.f = null; if (f) await f(); return r; } }; });
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 计划可选项目 } from "@/app/(app)/dashboard/plan-target-actions";
import { 默认落点项目, 写项目下一步 } from "@/lib/agent/plan-to-project";
import { readFileSync } from "node:fs";
import { 下一步文字上限 } from "@/lib/project/project-fields";
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { 北京日 } from "./helpers/beijing-date";
import { buildProposal, type Proposal } from "@/lib/agent/proposals";
import { 按日期近到远 } from "@/lib/agent/plan-order";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

afterAll(() => prisma.$disconnect());
const T0 = 1_700_000_000_000;
const 天 = 86_400_000;
const 日 = (n: number) => 北京日(new Date(T0 + n * 天));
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
const 刻 = (n: number) => new Date(`${日(n)}T10:00:00+08:00`);
const 标 = (p: string, n: number, 事 = "上门拜访") => ({ 项目: p, 事, 时: 刻(n).toISOString() });
const 况 = async (id: string) => { const p = await 取(id); return [p.nextStepText, p.nextStepAt?.toISOString() ?? null]; };
const 计划们 = async () => (await prisma.followPlan.findMany({ where: { customerId: 客户 } })).map((x) => x.subject);
describe("T-1373 改期卡", () => {
  it("甲：改到5、改回2、再改到5（十分钟内，卡内容一样）要真写", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    const 去 = { id: "add_plan-0-x", subject: "上门拜访", plannedAt: 刻(5).toISOString(), 改下一步: 标(p.id, 2) };
    const 回 = { id: "add_plan-0-x", subject: "上门拜访", plannedAt: 刻(2).toISOString(), 改下一步: 标(p.id, 5) };
    expect((await applyProposal(卡(去) as never)).ok).toBe(true);
    expect((await applyProposal(卡(回) as never)).ok).toBe(true);
    const r = await applyProposal(卡(去) as never);
    expect(r.ok).toBe(true); expect((await 况(p.id))[1]).toBe(刻(5).toISOString());
  });
  it("乙：现有下一步只有事没日子，没标的新卡：原来那件还在", async () => {
    const p = await 项目("甲", { nextStepText: "寄样品", nextStepAt: null });
    const r = await applyProposal(卡() as never);
    expect(r.ok).toBe(true);
    expect([(await 况(p.id))[0], ...(await 计划们())]).toContain("寄样品");
  });
  it("丙：核完到写之间同事换成另一件：不悄悄顶掉", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    插.f = () => prisma.project.update({ where: { id: p.id }, data: { nextStepText: "同事新约的事", nextStepAt: 刻(1) } });
    const r = await applyProposal(卡({ subject: "上门拜访", 改下一步: 标(p.id, 2) }) as never);
    expect(r).toMatchObject({ ok: false, 改下一步: { 事: "同事新约的事", 另记: true } });
    expect([(await 况(p.id))[0], ...(await 计划们())]).toContain("同事新约的事");
  });
  it("甲二：同一张改期卡连点两下只写一次，回第一次的结果", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    const c = 卡({ id: "add_plan-0-y", subject: "上门拜访", plannedAt: 刻(5).toISOString(), 改下一步: 标(p.id, 2) });
    const 一 = await applyProposal(c as never);
    expect(await applyProposal(c as never)).toEqual(一);
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: p.id } })).toBe(1);
  });
  it("乙二：没日子的那件留在项目下一步，新的记客户计划，回执照实说", async () => {
    const p = await 项目("甲", { nextStepText: "寄样品", nextStepAt: null });
    const r = await applyProposal(卡() as never) as { ok: boolean; message: string };
    expect(await 况(p.id)).toEqual(["寄样品", null]);
    expect(await 计划们()).toEqual(["确认报价细节"]);
    expect(r.message).toContain("项目下一步还是「寄样品」（没定日子，没有覆盖）");
    expect(r.message).toContain("记进了客户跟进计划");
    expect((await 计划可选项目(客户))).toMatchObject({ 项目们: [{ 原下一步文字: "寄样品", 原下一步没日子: true }] });
  });
  it("乙三：没日子那件的改期卡：填上日子，不多出一件", async () => {
    const p = await 项目("甲", { nextStepText: "寄样品", nextStepAt: null });
    const r = await applyProposal(卡({ subject: "寄样品", 改下一步: 标(p.id, 2, "寄样品") }) as never);
    expect(r.ok).toBe(true);
    expect((await 况(p.id))[1]).not.toBeNull();
    expect(await 计划们()).toEqual([]);
  });
  it("丁：同一天已有别的事，改期卡另出一张（两种先后都是）", async () => {
    for (const 改期在后 of [true, false]) {
      await prisma.project.deleteMany({});
      const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
      const c = { userId: 我, b: await getBusiness(), proposals: [] as Proposal[], 见过下一步: new Set([p.id]) };
      const 出 = (subject: string, 改: boolean) => TOOL_MAP.get("propose_plan")!.run({ id: 客户, subject, plannedAt: 日(5), reason: "测试", ...(改 ? { 改下一步: true } : {}) }, c as never);
      await 出(改期在后 ? "出报价" : "上门拜访", !改期在后);
      await 出(改期在后 ? "上门拜访" : "出报价", 改期在后);
      expect(c.proposals.map((x) => [(x as { subject: string }).subject, !!(x as { 改下一步?: unknown }).改下一步]).sort()).toEqual([["上门拜访", true], ["出报价", false]]);
    }
  });
});
describe("另记的卡回包丢了再点", () => {
  it("戊：另记卡已写成下一步，同事把这件改了日子，同一张再点：不撤同事的改期、不记成两份", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(6) });
    const c = 卡({ id: "add_plan-0-z", subject: "出报价", plannedAt: 刻(3).toISOString(), 改下一步: { ...标(p.id, 6), 另记: true } });
    expect((await applyProposal(c as never)).ok).toBe(true);
    expect(await 况(p.id)).toEqual(["出报价", 刻(3).toISOString()]);
    expect(await 计划们()).toEqual(["上门拜访"]);
    expect((await 写项目下一步({ id: 我, name: "yi", role: "SALES" } as never, p.id, "出报价", 刻(4).toISOString(), new Date(T0))).ok).toBe(true);
    expect((await applyProposal(c as never)).ok).toBe(false);
    expect(await 况(p.id)).toEqual(["出报价", 刻(4).toISOString()]);
    expect(await 计划们()).toEqual(["上门拜访"]);
  });
  it("己：没人动过，再点回第一次结果", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(6) });
    const c = 卡({ id: "add_plan-0-w", subject: "出报价", plannedAt: 刻(3).toISOString(), 改下一步: { ...标(p.id, 6), 另记: true } });
    const 一 = await applyProposal(c as never);
    expect(await applyProposal(c as never)).toEqual(一);
    expect(await 计划们()).toEqual(["上门拜访"]);
  });
  it("庚：原来那件已办完后写进去的卡，写完同事又办完清掉，同一张再点：不把办完的事写回来", async () => {
    const p = await 项目("甲", { nextStepText: null, nextStepAt: null });
    const c = 卡({ id: "add_plan-0-g", subject: "出报价", plannedAt: 刻(3).toISOString(), 改下一步: { 项目: p.id, 事: "", 时: "" } });
    expect((await applyProposal(c as never)).ok).toBe(true);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepText: null, nextStepAt: null } });
    expect((await applyProposal(c as never)).ok).toBe(false);
    expect(await 况(p.id)).toEqual([null, null]);
  });
  it("辛：改期已写成，隔了二十分钟再点同一张：说已经是这一天，不说还没记、不多写", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    const c = 卡({ id: "add_plan-0-x2", subject: "上门拜访", plannedAt: 刻(5).toISOString(), 改下一步: 标(p.id, 2) });
    expect((await applyProposal(c as never)).ok).toBe(true);
    vi.setSystemTime(new Date(T0 + 20 * 60_000));
    const r = await applyProposal(c as never) as { ok: boolean; message: string };
    expect(r.ok).toBe(true); expect(r.message).toContain("已经是「上门拜访」");
    expect(await 况(p.id)).toEqual(["上门拜访", 刻(5).toISOString()]);
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: p.id } })).toBe(1);
  });
});

describe("T-1418 拟卡：哪张带改期标记整批重算", () => {
  const 拟 = async (们: [string, boolean][]) => {
    await prisma.project.deleteMany({});
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    const c = { userId: 我, b: await getBusiness(), proposals: [] as Proposal[], 见过下一步: new Set([p.id]) };
    let n = 3;
    for (const [subject, 改] of 们) await TOOL_MAP.get("propose_plan")!.run({ id: 客户, subject, plannedAt: 日(n++), reason: "测试", ...(改 ? { 改下一步: true } : {}) }, c as never);
    return c.proposals.map((x) => [(x as { subject: string }).subject, !!(x as { 改下一步?: unknown }).改下一步]);
  };
  it("三张都说改期、第三张对得上：归第三张", async () => {
    expect(await 拟([["出报价", true], ["发合同", true], ["上门拜访", true]])).toEqual([["出报价", false], ["发合同", false], ["上门拜访", true]]);
  });
  it("只有「出报价」说改期，同批「上门」没说（先后都行）：归上门", async () => {
    expect(await 拟([["出报价", true], ["上门", false]])).toEqual([["出报价", false], ["上门", true]]);
    expect(await 拟([["上门", false], ["出报价", true]])).toEqual([["上门", true], ["出报价", false]]);
  });
  it("只有一张、是另一件事却说改期：不带标记，原来那件留着（T-1364）", async () => {
    expect(await 拟([["出报价", true]])).toEqual([["出报价", false]]);
  });
  it("只有一张、事由写法不同：照旧按改期", async () => {
    expect(await 拟([["去现场看看", true]])).toEqual([["去现场看看", true]]);
  });
});
