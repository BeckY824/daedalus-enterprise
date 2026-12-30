/** T-0728：给模型的材料收在 lib/agent/material.ts。钉拼出来的整段文字（系统提示 + 提问 + 组织回答那句）。名字全是编的，时刻是注入的。 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 决策: [] as string[][], 回答: [] as string[][], calls: [] as { name: string; args: unknown }[], n: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async (ms: { content: unknown }[]) => {
    记.决策.push(ms.map((m) => String(m.content ?? "")));
    const next = 记.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${++记.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (ms: { content: unknown }[], _o: unknown, token: (t: string) => void) => {
    记.回答.push(ms.map((m) => String(m.content ?? "")));
    token("拟好了，你点确认才会改。");
    return "拟好了，你点确认才会改。";
  },
}));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { resetDb } from "./reset";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 规则 } from "@/lib/enterprise/rules";
import type { 页面范围 } from "@/lib/agent/intents";

const 现在 = new Date(1_700_013_600_000);
const 零点后 = new Date(1_699_977_900_000); // UTC 16:05 = 北京次日 00:05
const 我 = "t0728_me", 同 = "t0728_mate", 教 = "t0728_coach";
const b = { ...DEFAULT_BUSINESS, projectMode: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1"); vi.stubEnv("AGENT_INTENTS", "0");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const [id, bizRole] of [[我, "sales"], [同, "sales"], [教, "coach"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  }
  await prisma.customer.create({ data: { id: "t0728_c1", name: "编造甲公司", phone: "", createdAt: 现在, bizLine: "内贸", salesOwnerId: 同 } });
  记.决策 = []; 记.回答 = []; 记.calls = []; 记.n = 0;
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

async function 问(question: string, 谁 = 我, calls: typeof 记.calls = [], 页面范围?: 页面范围) {
  记.calls = [...calls]; 记.决策 = []; 记.回答 = [];
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(谁, () => runAgent({ question, 原话: question, user: { id: 谁, name: `名${谁}` }, b, 页面范围 }));
  const 末 = 记.回答[0];
  return { r, 整段: `【系统】\n${记.决策[0][0]}\n【提问】\n${记.决策[0][1]}\n【组织回答】\n${末[末.length - 1]}` };
}
const 钉 = (整段: string) => expect(整段).toMatchSnapshot();

it("普通问", async () => 钉((await 问("帮我看看最近的情况")).整段));
it("查不到", async () => 钉((await 问("编造查无是谁", 我, [{ name: "find_person", args: { name: "编造查无" } }])).整段));
it("要出卡", async () => {
  const { r, 整段 } = await 问("给编造甲公司记一笔：刚通了电话", 同, [{ name: "propose_followup", args: { id: "t0728_c1", type: "电话沟通", content: "刚通了电话", reason: "人刚口述了这次沟通" } }]);
  expect(r.proposals.length).toBeGreaterThan(0);
  钉(整段);
});
it("建档", async () => 钉((await 问("把这张名片建档：编造乙公司 编造人")).整段));
it("看不到金额的人问钱", async () => {
  await setSetting(字段权限key, { 商机金额: { sales: "藏" } }); invalidateSettingsCache();
  钉((await 问("本月成交金额是多少")).整段);
});
it("教练问别人的客户", async () => 钉((await 问("编造甲公司现在什么情况", 教)).整段));
it("范围注：收窄中的教练，系统提示里带「仅限你负责范围内」那一条", async () => {
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(教练范围开关key, true);
  await setSetting(教练范围名单key, { [教]: [同] });
  invalidateSettingsCache(); 忘掉企业版范围();
  const { 整段 } = await 问("一共有多少客户", 教);
  expect(整段).toContain("这位用户只能看到他负责范围内的人的数据");
  钉(整段);
});
it("页面筛选注：客户页带筛选、还有一样没带上", async () => {
  const { 整段 } = await 问("这一页有几条", 我, [], { 表: "客户", 工具: "search_customers", 参数: "{}", 名字: [], 筛选: { keyword: "编造" }, 未带上: true });
  expect(整段).toContain("当前客户页的筛选已在");
  expect(整段).toContain("客户页上还有一样筛选没带给你");
  钉(整段);
});
it("跨北京零点：几号按北京算", async () => {
  vi.setSystemTime(零点后);
  const { 整段 } = await 问("帮我看看最近的情况");
  expect(整段).toContain("现在是 2023-11-15 00:05（周三）");
  expect(整段).toContain("本周 周一 11-13（已过）、周二 11-14（已过）、周三 11-15、");
  钉(整段);
});
it("两个不同的人、相隔一小时问：最前那段一字不差（同一权限）", async () => {
  await 问("帮我看看最近的情况", 我);
  const 甲 = 记.决策[0][0];
  vi.setSystemTime(new Date(现在.getTime() + 3_600_000));
  await 问("帮我看看最近的情况", 同);
  const 乙 = 记.决策[0][0];
  const 界 = 甲.indexOf("\n你是销售「");
  expect(界).toBeGreaterThan(0);
  expect(乙.slice(0, 界)).toBe(甲.slice(0, 界));
  expect(乙).not.toBe(甲);
  for (const 要在前面 of ["query_records 的客户字段", "取值表", "规则：", "问题前面可能附着"]) expect(甲.slice(0, 界)).toContain(要在前面);
  for (const 不在前面 of [`名${我}`, "现在是 ", "日期对照（"]) expect(甲.slice(0, 界)).not.toContain(不在前面);
});
