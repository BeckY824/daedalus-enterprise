/** 同名客户：「涉及客户」只认写了完整名字（含「同名第 N 位」）的，不猜，免得追问按钮指错人。素材全编造。 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 收提到的 } from "@/lib/agent/list-customers";
import { resetDb } from "./reset";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "" }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "qa-call", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { token(model.answer); return model.answer; },
}));
beforeEach(async () => { await resetDb(); });
afterAll(async () => { await prisma.$disconnect(); });

it.each(["find_person", "search_customers"])("%s 查到两位同名：两位都在「涉及客户」里，编号各对各的", async (tool) => {
  await prisma.user.create({ data: { id: "qa-user", email: "qa@example.invalid", name: "QA", password: "unused", role: "ADMIN" } });
  const 建 = async (天: number) => (await prisma.customer.create({ data: { name: "重名样例户", phone: "", salesOwnerId: "qa-user", createdAt: new Date(天 * 86_400_000) } })).id;
  const 一 = await 建(20_000), 二 = await 建(20_001);
  model.calls = [{ name: tool, args: tool === "find_person" ? { name: "重名样例户" } : { query: "重名样例户" } }];
  model.answer = "有 2 位：重名样例户（同名第 1 位）在跟进，重名样例户（同名第 2 位）也在跟进。";
  const { runAgent } = await import("@/lib/agent/run");
  const r = await runAgent({ question: "重名样例户", user: { id: "qa-user", name: "QA" }, b: DEFAULT_BUSINESS });
  expect(r.customers.map((c) => [c.id, c.name]).sort((a, b) => a[1].localeCompare(b[1]))).toEqual([[一, "重名样例户（同名第 1 位）"], [二, "重名样例户（同名第 2 位）"]]);
});

describe("回答写明了第几位：只列那几位，不排到前面、不挤掉别人", () => {
  const 位 = (n: number) => ({ id: `t${n}`, name: `样例户（同名第 ${n} 位）`, followStatus: "" });
  const 收 = (候选: { id: string; name: string; followStatus: string }[], 回答: string) => { const m = new Map(); 收提到的(m, 候选, 回答); return [...m.keys()]; };
  it("两位里只答第 2 位", () => expect(收([位(1), 位(2)], "样例户（同名第 2 位）最近没跟进")).toEqual(["t2"]));
  it("六位里只答第 6 位：不被前五位挤掉", () => expect(收([1, 2, 3, 4, 5, 6].map(位), "样例户（同名第 6 位）最近没跟进")).toEqual(["t6"]));
  it("五位同名答一位，另一家也在", () => expect(收([...[1, 2, 3, 4, 5].map(位), { id: "别", name: "另一家", followStatus: "" }], "样例户（同名第 1 位）和另一家都在跟进")).toEqual(["t1", "别"]));
  it.each(["样例户：第 2、3 位没人跟。", "第 1 位样例户在跟进，第 2 位没人跟。", "样例户第 **2** 位没人跟。", "叫「样例户」的有三家"])("没写完整名字的不猜：%s", (回答) => {
    expect(收([位(1), 位(2), 位(3)], 回答)).toEqual([]);
  });
  it("写了完整名字后又提到别的第几位：只列写完整的", () => expect(收([位(1), 位(2)], "样例户（同名第 2 位）没人跟，金额排第 1 位")).toEqual(["t2"]));
});

it("答话带记号、只写裸名：界面见不到记号，「涉及客户」只出对的那一位", async () => {
  await prisma.user.create({ data: { id: "qa-user", email: "qa@example.invalid", name: "QA", password: "unused", role: "ADMIN" } });
  const 建 = async (天: number) => (await prisma.customer.create({ data: { name: "重名样例户", phone: "", salesOwnerId: "qa-user", createdAt: new Date(天 * 86_400_000) } })).id;
  await 建(20_000); await 建(20_001);
  model.calls = [{ name: "search_customers", args: { query: "重名样例户" } }];
  model.answer = "重名样例户[[客2]]还在跟进，另一位[[客9]]查不到。";
  const { runAgent } = await import("@/lib/agent/run");
  let 流 = "";
  const r = await runAgent({ question: "重名样例户", user: { id: "qa-user", name: "QA" }, b: DEFAULT_BUSINESS }, { onToken: (t: string) => { 流 += t; } });
  expect(r.text).toBe("重名样例户还在跟进，另一位查不到。");
  expect(流).not.toContain("[[");
  expect(r.customers).toHaveLength(1);
});
