/**
 * T-1764：名下 0 位的人问「一共有多少客户」，固定话要给看得到的数，不能只答「您负责的客户有 0 位」。
 * 走 runAgent，替身模型只调一次 search_customers。名字是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import dayjs from "dayjs";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[] }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "c", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => {
    token("模型自己的话。");
    return "模型自己的话。";
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 早 = new Date(现在.getTime() - 400 * 86_400_000);
const 教练 = "t1764_coach", 甲 = "t1764_a", 乙 = "t1764_b";
const b = { ...DEFAULT_BUSINESS, projectMode: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const [id, bizRole] of [[教练, "coach"], [甲, "sales"], [乙, "sales"]]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await setSetting(规则.按组织看客户.key, true);
  const 建 = (name: string, salesOwnerId: string, createdAt = 早) => prisma.customer.create({ data: { name, phone: "", createdAt, salesOwnerId } });
  await 建("编造一", 甲, 现在);
  await 建("编造二", 甲);
  await 建("编造三", 乙);
  const 海 = await 建("编造公海", 乙);
  await prisma.customerPool.create({ data: { customerId: 海.id } });
  invalidateSettingsCache(); 忘掉企业版范围();
  model.calls = [];
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 问 = async (谁: string, question: string, args: Record<string, unknown> = {}) => {
  model.calls = [{ name: "search_customers", args: { scope: "mine", ...args } }];
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(谁, () => runAgent({ question, 原话: question, user: { id: 谁, name: `名${谁}` }, b } as never, {} as never));
  return r.text;
};

it("名下 0 位问总数：答看得到的数，并写明自己负责 0 位", async () => {
  expect(await 问(教练, "一共有多少客户")).toContain("您看得到的客户有 3 位，其中您负责的 0 位（不含公海）。");
});

it.each(["我有几个客户", "我一共有多少客户", "我负责的客户有几个"])("问自己的「%s」仍答 0 位", async (q) => {
  const text = await 问(教练, q);
  expect(text).toContain("您负责的客户有 0 位（不含公海）。");
  expect(text).not.toContain("看得到");
});

it.each(["我还有多少客户", "我跟进的客户有多少", "归我管的客户有几位", "给我分了几个客户", "名下有几个客户", "我今年新建了几个客户", "帮我看看我还有多少客户"])("句子里说到自己的「%s」仍答 0 位", async (q) => {
  const text = await 问(教练, q);
  expect(text).toContain("您负责的客户有 0 位（不含公海）。");
  expect(text).not.toContain("看得到");
});

it.each([
  "我的团队有多少客户", "我的下属有多少客户", "有多少客户在跟进", "统计一下客户", "帮我统计一下客户",
  "我们有多少客户", "我能看到多少客户", "我看得到的客户有多少", "咱们公司一共多少客户", "全部客户有多少", "总共有多少客户", "帮我查一下一共有多少客户",
])("没在问自己名下的「%s」答看得到的数", async (q) => {
  expect(await 问(教练, q)).toContain("您看得到的客户有 3 位，其中您负责的 0 位（不含公海）。");
});

it("「统计一下客户」带建档条件：说符合这次条件的", async () => {
  const text = await 问(教练, "统计一下客户", { createdFrom: dayjs(现在).startOf("month").format("YYYY-MM-DD") });
  expect(text).toContain("符合这次条件的客户里，您看得到的有 1 位");
});

it("带建档条件：说符合这次条件的", async () => {
  const text = await 问(教练, "本月新建的客户一共有多少", { createdFrom: dayjs(现在).startOf("month").format("YYYY-MM-DD") });
  expect(text).toContain("符合这次条件的客户里，您看得到的有 1 位，其中您负责的 0 位（不含公海）。");
});

it("收窄教练只数名单内的人", async () => {
  await setSetting(教练范围开关key, true);
  await setSetting(教练范围名单key, { [教练]: [甲] });
  invalidateSettingsCache(); 忘掉企业版范围();
  expect(await 问(教练, "一共有多少客户")).toContain("您看得到的客户有 2 位，其中您负责的 0 位");
});

it("名下有客户的人答法不变", async () => {
  const text = await 问(甲, "一共有多少客户");
  expect(text).toBe("模型自己的话。");
});
