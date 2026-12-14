/**
 * 1215A 03f：查询总数 0 时，页面那句写死的「未找到」之后，要把工具数好的「没登记签订日期 N 笔」补上，别盖掉。
 * 没有这个数 / 为 0 / 还查到了别的 → 原话一个字不变（或根本不走全空）。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "" }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "qa-call", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => {
    for (const ch of model.answer) token(ch);
    return model.answer;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 原话 = "当前可访问范围内未找到匹配记录（0 条）；记录可能不存在，也可能无权访问，无法据此区分。";
const 补句 = (n: number) => `另外按其余条件有 ${n} 笔订单没登记签订日期，按签订日期筛不到，不等于没签。`;
let 总管理Id = "";
let 客户Id = "";

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  model.calls = []; model.answer = "模型自己的话。";
  const u = await prisma.user.create({ data: { email: "dir@example.invalid", name: "总管理甲", title: "", role: "SALES", password: "x" } });
  总管理Id = u.id;
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache(); 忘掉企业版范围();
  客户Id = (await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000001", salesOwnerId: u.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

async function 建没登记单(n: number) {
  for (let i = 0; i < n; i++) {
    await prisma.project.create({ data: { name: `没登记${i}`, customerId: 客户Id, ownerId: 总管理Id, creatorId: 总管理Id, phase: "订单", node: "合同签订", currency: "CNY", amount: 10, contractAmount: 10, remark: "只写了备注" } as never });
  }
}
const 按签订日期查 = { name: "query_records", args: { 表: "项目", 条件: [{ 字段: "备注", 运算: "包含", 值: "签订日期" }] } };
async function 问() {
  const { runAgent } = await import("@/lib/agent/run");
  const tokens: string[] = [];
  const r = await runAgent({ question: "查签订日期的订单", user: { id: 总管理Id, name: "总管理甲" }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { onToken: (t) => tokens.push(t) });
  return { text: r.text, emitted: tokens.join("") };
}

it("总数 0 且带没登记 N：写死原话后补写死的一句，N 取工具数", async () => {
  await 建没登记单(3);
  model.calls = [{ ...按签订日期查 }];
  const r = await 问();
  expect(r.text).toBe(原话 + 补句(3));
  expect(r.emitted).toBe(r.text);
  expect(r.text).not.toContain("模型自己的话");
});

it("没有这个数（不是按签订日期筛）：原话一个字不变", async () => {
  await 建没登记单(3);
  model.calls = [{ name: "query_records", args: { 表: "项目", 条件: [{ 字段: "名称", 运算: "包含", 值: "不存在的名字" }] } }];
  const r = await 问();
  expect(r.text).toBe(原话);
});

it("N = 0：原话一个字不变", async () => {
  model.calls = [{ ...按签订日期查 }];
  const r = await 问();
  expect(r.text).toBe(原话);
});

it("多次查询都带数：取最后一次，不相加", async () => {
  await 建没登记单(3);
  model.calls = [{ ...按签订日期查 }, { name: "query_records", args: { 表: "项目", 条件: [{ 字段: "备注", 运算: "包含", 值: "签订日期：" }] } }];
  const r = await 问();
  expect(r.text).toBe(原话 + 补句(3));
});

it("混合别的工具（另一次查询查到了客户）：不走全空，仍是模型的回答，不补句", async () => {
  await 建没登记单(3);
  model.calls = [{ ...按签订日期查 }, { name: "query_records", args: { 表: "客户", 条件: [{ 字段: "姓名", 运算: "等于", 值: "编造客户乙" }] } }];
  const r = await 问();
  expect(r.text).toBe("模型自己的话。");
});
