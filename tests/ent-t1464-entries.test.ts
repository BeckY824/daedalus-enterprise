/** T-1464：三个出卡入口走真的 runAgent + add_plan（只替模型）；另记的客户计划挂哪个项目；月底年底。时钟固定注入，数据编造。 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";
import dayjs from "dayjs";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "t", role: "SALES", title: "" }, 卡参: {} as Record<string, string>, 出过: false, 张们: null as Record<string, string>[] | null }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  buildSystemPrompt: () => "系统提示",
  chatMessagesJSON: async () => ({ final: true }),
  chatTextStream: async (_m: unknown, _o: unknown, onToken: (t: string) => void) => (onToken("好的"), "好的"),
  chatTools: async () => {
    if (mocks.出过) return { text: "", toolCalls: [] };
    mocks.出过 = true;
    return { text: "", toolCalls: (mocks.张们 ?? [mocks.卡参]).map((参, i) => ({ id: `c${i}`, function: { name: "propose_plan", arguments: JSON.stringify(参) } })) };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false, 视图外部拦: async () => {} }));
vi.mock("@/lib/ai-quota-db", () => ({ consumeUserAiQuotaPersist: async () => null }));
vi.mock("@/lib/ai-usage", () => ({ recordAiUse: async () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { POST } from "@/app/api/ai/stream/route";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 核日子 } from "@/lib/agent/plan-week-check";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 北京日 } from "./helpers/beijing-date";
import type { SessionUser } from "@/lib/auth";

const 日 = 86_400_000;
const 周一 = 1_800_000_000_000 + 3 * 日;
const 天 = (n: number) => 北京日(周一 + n * 日);
let 客户 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(周一));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("AGENT_INTENTS", "0");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const u = await prisma.user.create({ data: { email: "t1464", name: "乙", title: "销售", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  mocks.user.id = u.id;
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13900000001", salesOwnerId: u.id } })).id;
  mocks.出过 = false;
  mocks.张们 = null;
  mocks.卡参 = { id: 客户, subject: "致电确认付款方式", plannedAt: 天(1), method: "电话沟通", 日期依据: "下周二", reason: "客户约了时间" };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 话 = "编造公司 王先生说「下周二我给您致电确认付款方式」，帮我排一下";
const 聊天 = "帮我记一下和 编造公司 的微信聊天\n王先生 00:10\n下周二我给您致电确认付款方式\n我 00:12\n好的";
const 日们 = (卡们: unknown[]) => (卡们 as { kind: string; plannedAt: string }[]).filter((c) => c.kind === "add_plan")
  .map((c) => (c.plannedAt.length > 10 ? 时刻转北京墙钟(new Date(c.plannedAt))!.slice(0, 10) : c.plannedAt));
const 网页 = async (question: string) => {
  const 全 = await (await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question, 发出于: 周一 }) }))).text();
  const 行 = 全.split("\n").map((l) => l.replace(/^data:\s*/, "")).filter((l) => l.includes('"proposals"'));
  expect(行.length, 全.slice(0, 600)).toBeGreaterThan(0);
  const j = JSON.parse(行[行.length - 1]);
  return 日们(j.answer.proposals);
};

describe("三个入口：模型给明天，卡上是下周二", () => {
  it("飞书出卡", async () => {
    const r = await 默认出卡({ 文: 话, 我: mocks.user as unknown as SessionUser, 收到: new Date(周一) });
    expect(日们(r.卡们)).toEqual([天(8)]);
  });
  it("首页 X³", async () => expect(await 网页(话)).toEqual([天(8)]));
  it.each([[1, 8], [8, 1]])("模型同一件事出两张（+%i、+%i）：只出下周二一张", async (a, b) => {
    mocks.张们 = [a, b].map((n) => ({ ...mocks.卡参, plannedAt: 天(n) }));
    expect(await 网页(话)).toEqual([天(8)]);
  });
  it("网页粘贴聊天", async () => expect(await 网页(聊天)).toEqual([天(8)]));
  it.each([["", "14:00"], ["下午三点", undefined]])("出卡带默认钟点标记（T-1515，原话钟点「%s」）", async (钟, 标) => {
    mocks.卡参 = { ...mocks.卡参, plannedAt: `${天(8)} 14:00` };
    const r = await 默认出卡({ 文: `下周二${钟}给编造公司致电`, 我: mocks.user as unknown as SessionUser, 收到: new Date(周一) });
    expect((r.卡们[0] as { 默认钟点?: string }).默认钟点).toBe(标);
  });
});

describe("记成客户计划时挂哪个项目", () => {
  const 项目 = (补: Record<string, unknown> = {}, customerId = 客户) =>
    prisma.project.create({ data: { name: "编造项目", customerId, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "商机", node: "需求确认", ...补 } as never });
  /** 现有下一步更近：新卡退回记客户计划 */
  const 近 = { nextStepAt: new Date(周一 + 日), nextStepText: "送样" };
  const 记 = async (选项: { 来源项目?: string; 同批项目?: string } = {}) => {
    const r = await applyProposal({ id: "p1", kind: "add_plan", customerId: 客户, customerName: "编造公司", reason: "r", subject: "确认付款方式", plannedAt: 天(8), method: "电话沟通" } as never, 选项);
    expect(r).toMatchObject({ ok: true });
    const 们 = await prisma.followPlan.findMany({ where: { customerId: 客户 } });
    expect(们).toHaveLength(1);
    return 们[0].tagProjectId;
  };
  it("同批沟通挂了项目（来源项目）：挂它", async () => {
    const a = await 项目(近);
    await 项目(近);
    expect(await 记({ 来源项目: a.id })).toBe(a.id);
  });
  it("同批前面那张写进的项目：挂它", async () => {
    await 项目(近);
    const b = await 项目(近);
    expect(await 记({ 同批项目: b.id })).toBe(b.id);
  });
  it.each([["一个在推", 1], ["几个在推", 3], ["没有项目", 0]])("%s、没有来源：空着", async (_名, n) => {
    for (let i = 0; i < n; i++) await 项目(近);
    expect(await 记()).toBeNull();
  });
  it.each([["已结束", { result: "丢单" }], ["进了公海", { pooledAt: new Date(周一 - 日) }]])("来源项目%s：不硬挂", async (_名, 补) => {
    const a = await 项目(补);
    expect(await 记({ 来源项目: a.id })).toBeNull();
  });
  it("来源项目不属于这位客户：不挂", async () => {
    const 别 = await prisma.customer.create({ data: { name: "另一家编造公司", phone: "13900000002", salesOwnerId: mocks.user.id } });
    const a = await 项目({}, 别.id);
    expect(await 记({ 来源项目: a.id })).toBeNull();
  });
});

describe("月底、年底跨过去", () => {
  it.each([["月底", 7], ["年底", 4]])("%s周一说下周二", (_名, 前几位) => {
    let 刻 = 周一;
    while (北京日(刻).slice(0, 前几位) === 北京日(刻 + 8 * 日).slice(0, 前几位)) 刻 += 7 * 日;
    for (const 给 of [北京日(刻 + 日), 北京日(刻 + 8 * 日)]) {
      const r = 核日子({ kind: "add_plan", subject: "致电确认付款方式", plannedAt: 给 }, "下周二我给您致电确认付款方式", dayjs(刻), "下周二");
      expect(r.卡.plannedAt).toBe(北京日(刻 + 8 * 日));
    }
  });
});
