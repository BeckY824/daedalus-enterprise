/** T-1828：给 X³ 的材料按段记字数（只记段名和数字）；页面说明一次材料里只给一遍。名字、问题全是编的。 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 发出: [] as string[][], 不吃tools: false, 调: [] as { name: string; args: unknown }[], n: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    if (记.不吃tools) throw Object.assign(new Error("no tools"), { status: 400 });
    const next = 记.调.shift();
    return { text: "", toolCalls: next ? [{ id: `c${++记.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (ms: { content: unknown }[], _o: unknown, token: (t: string) => void) => {
    记.发出.push(ms.map((m) => String(m.content ?? "")));
    token("编造的回答。");
    return "编造的回答。";
  },
}));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 拼上下文, type HistoryTurn } from "@/lib/agent/material";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t1828_me";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 问题 = "编造丙公司最近怎么样";
const 页 = "客户页（编造的页面说明）";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1"); vi.stubEnv("AGENT_INTENTS", "0");
  await resetDb();
  await setSetting("business", { projectMode: true });
  await prisma.user.create({ data: { id: 我, name: "名甲", email: "t1828@example.invalid", role: "SALES", title: "", password: "x" } });
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales", line: "内贸" } });
  记.发出 = []; 记.不吃tools = false; 记.调 = []; 记.n = 0;
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

async function 问(extra: { history?: HistoryTurn[]; 页面上下文?: string } = {}) {
  const 行: string[] = [];
  vi.spyOn(console, "info").mockImplementation((s: unknown) => { 行.push(String(s)); });
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: 问题, 原话: 问题, user: { id: 我, name: "名甲" }, b, ...extra }));
  const 日志 = 行.filter((s) => s.startsWith("[agent] 材料字数 "));
  const 末 = 记.发出[0];
  return { r, 日志, 字: 日志[0] ? (JSON.parse(日志[0].slice("[agent] 材料字数 ".length)) as Record<string, number>) : null, 末 };
}
const 段名 = ["系统提示固定部分", "个人习惯", "打法段", "页面说明", "早先对话", "最近对话", "这次的问题", "工具结果合计"];
const 次数 = (全: string, 子: string) => 全.split(子).length - 1;

it("第一次问、没有历史：历史两段记 0，别的照实；日志只有段名和数字", async () => {
  const { 日志, 字, 末 } = await 问();
  expect(日志).toHaveLength(1);
  expect(Object.keys(字!)).toEqual(段名);
  expect(Object.values(字!).every((n) => Number.isInteger(n))).toBe(true);
  expect(字).toMatchObject({ 页面说明: 0, 早先对话: 0, 最近对话: 0, 这次的问题: 问题.length, 工具结果合计: 0 });
  expect(字!.系统提示固定部分 + 字!.打法段 + 字!.个人习惯).toBe(末[0].length);
  expect(日志[0]).not.toContain("编造");
});
it("聊了很多轮：早先、最近分开记；工具结果合计", async () => {
  const history: HistoryTurn[] = [{ q: "早问一", a: "早答", 早: true, 序: 1 }, { q: "近问二号", a: "近答二号", 序: 9 }];
  记.调 = [{ name: "find_person", args: { name: "编造查无" } }];
  const { 字, 末 } = await 问({ history });
  expect(字).toMatchObject({ 早先对话: 5, 最近对话: 8 });
  const 工具 = 末.slice(2, -1).find((s) => s.length && 字!.工具结果合计 === s.length);
  expect(工具).toBeTruthy();
});
it("中途换成不用原生工具：只记最后真发出去的那份系统提示", async () => {
  记.不吃tools = true;
  const { 字, 末 } = await 问();
  expect(末[0]).toContain("你能调用的工具");
  expect(字!.系统提示固定部分 + 字!.打法段 + 字!.个人习惯).toBe(末[0].length);
});
it("日志写失败不影响回答", async () => {
  vi.spyOn(console, "info").mockImplementation((s: unknown) => { if (String(s).includes("材料字数")) throw new Error("写不进"); });
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: 问题, 原话: 问题, user: { id: 我, name: "名甲" }, b }));
  expect(r.text).toContain("编造的回答");
});
it("页面说明整次材料里只给一遍，留挨着问题那份", async () => {
  const { 字, 末 } = await 问({ 页面上下文: 页 });
  expect(次数(末.join("\n"), 页)).toBe(1);
  expect(末[1]).toContain(`当前所在页面：${页}\n\n问题：`);
  expect(字!.页面说明).toBe(页.length);
});
it("页面说明为空：系统提示不提页面、问题前不多出空行", async () => {
  const { 末 } = await 问({ 页面上下文: "" });
  expect(末[0]).not.toContain("问题上方写着「当前所在页面」");
  expect(末[1]).toBe(`问题：${问题}`);
});
it("上一段写到上限要接着写时，页面说明还在问题旁边", () => {
  const h: HistoryTurn[] = [{ q: "写封信", a: "写到一半", 断: true }];
  expect(次数(拼上下文(h, "接着写", 页), `当前所在页面：${页}`)).toBe(1);
  expect(拼上下文(h, "接着写", "")).toBe(拼上下文(h, "接着写"));
});
