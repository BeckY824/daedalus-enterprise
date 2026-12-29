/** T-1451：计划卡、改期卡、改状态卡带卡号只落一次（内存记忆清掉、并发、撤销、别人来点）。时钟固定注入。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 写项目下一步 } from "@/lib/agent/plan-to-project";
import { 确认过的卡, 凭据对应卡 } from "@/lib/enterprise/ai-card-seen";
import { 北京日 } from "./helpers/beijing-date";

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

const 刻 = (n: number) => new Date(`${日(n)}T10:00:00+08:00`);
const 标 = (p: string, n: number, 事 = "上门拜访") => ({ 项目: p, 事, 时: 刻(n).toISOString() });
const 清内存 = () => { 确认过的卡.clear(); 凭据对应卡.clear(); };
const 号 = (n: string) => ({ 卡号: `home:t:${n}` });
const 点 = (c: unknown, o?: { 卡号: string }) => applyProposal(c as never, o);
const 计划数 = () => prisma.followPlan.count({ where: { customerId: 客户 } });
const 记号数 = () => prisma.entAiCardOnce.count();

describe("T-1451 计划卡、改期卡只落一次", () => {
  it("断网后再点、进程已重启：只有一条待办，卡显示已写入", async () => {
    const c = 卡();
    expect((await 点(c, 号("a"))).ok).toBe(true);
    清内存();
    vi.setSystemTime(new Date(T0 + 天));
    const 再 = await 点(c, 号("a"));
    expect(再).toMatchObject({ ok: true });
    expect(await 计划数()).toBe(1);
  });
  it("两个窗口同时点同一张：只成一条", async () => {
    const c = 卡();
    const r = await Promise.all([点(c, 号("b")), 点(c, 号("b"))]);
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    expect(await 计划数()).toBe(1);
  });
  it("写入被拒：不留记号，改好还能点", async () => {
    expect((await 点(卡({ subject: "" }), 号("c"))).ok).toBe(false);
    expect(await 记号数()).toBe(0);
    expect((await 点(卡(), 号("c"))).ok).toBe(true);
    expect(await 计划数()).toBe(1);
  });
  it("撤销后再点：能再写一条（改状态卡，计划类没有撤销）", async () => {
    const c = { id: "set_status-1", kind: "set_status", field: "decisionStatus", to: "对比中", customerId: 客户, customerName: "编造公司", reason: "测试" };
    const 现 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).decisionStatus;
    const 原 = await 现();
    const a = await 点(c, 号("d"));
    expect(a).toMatchObject({ ok: true });
    expect(await 记号数()).toBe(1);
    expect(a.ok && a.撤销 && (await undoProposal(a.撤销)).ok).toBe(true);
    expect(await 现()).toBe(原);
    expect(await 记号数()).toBe(0);
    expect((await 点(c, 号("d"))).ok).toBe(true);
    expect(await 现()).toBe("对比中");
  });
  it("同一轮两张内容一样的卡（同批多张）：各写各的；不是同一轮的只排一条（T-1578）", async () => {
    const c = 卡();
    expect((await 点(c, 号("e1"))).ok).toBe(true);
    expect((await 点({ ...c, id: "另一张" }, 号("e2"))).ok).toBe(false);
    expect(await 计划数()).toBe(1);
    expect((await 点({ ...c, id: "同轮另一张" }, { ...号("e3"), 同批多张: true } as never)).ok).toBe(true);
    expect(await 计划数()).toBe(2);
  });
  it("老对话里没卡号的卡：照旧，不记记号", async () => {
    const c = 卡();
    expect((await 点(c)).ok).toBe(true);
    expect(await 记号数()).toBe(0);
    expect(await 计划数()).toBe(1);
  });
  it("别人拿这张卡号来点：不认", async () => {
    const c = 卡();
    expect((await 点(c, 号("g"))).ok).toBe(true);
    清内存();
    当(他);
    const r = await 点(c, 号("g"));
    expect(r.ok).toBe(false);
    expect(await 计划数()).toBe(1);
  });
  it("改期卡再点：不再改一次、不多一条日志", async () => {
    const p = await 项目("甲", { nextStepText: "上门拜访", nextStepAt: 刻(2) });
    const c = 卡({ subject: "上门拜访", plannedAt: 刻(5).toISOString(), 改下一步: 标(p.id, 2) });
    expect((await 点(c, 号("h"))).ok).toBe(true);
    expect((await 写项目下一步({ id: 我, name: "yi", role: "SALES" } as never, p.id, "上门拜访", 刻(7).toISOString(), new Date(T0))).ok).toBe(true);
    const 日志 = await prisma.auditLog.count();
    清内存();
    expect(await 点(c, 号("h"))).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).nextStepAt?.toISOString()).toBe(刻(7).toISOString());
    expect(await prisma.auditLog.count()).toBe(日志);
  });
});
