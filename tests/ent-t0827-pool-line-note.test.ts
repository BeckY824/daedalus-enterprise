/**
 * T-0827：工具结果带着「别线说明」时，答案末尾由程序补一句「别的业务线在公海的项目没有算进来。」（模型 14 次只说了 3 次）。
 * 流式推出去的字和返回的 text（落库、手机、复制都用它）必须一样；补不补只看工具带没带说明，不看有没有别线项目。名字全是编的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", n: 0 }));
const 口子 = vi.hoisted(() => ({ 收着: true }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.n += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { for (const ch of model.answer) token(ch); return model.answer; },
}));
vi.mock("@/lib/enterprise/pool-line-gate", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/pool-line-gate")>();
  return { ...m, 开AI口: async (x: Parameters<typeof m.开AI口>[0]) => ({ ...(await m.开AI口(x)), 收着: 口子.收着 }) };
});

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 别线公海没算句, 补别线句, 说过别线没算 } from "@/lib/agent/pool-line-note";
import { resetDb } from "./reset";

const 我 = "t0827_me";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1"); vi.stubEnv("AGENT_INTENTS", "0");
  await resetDb();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache(); 忘掉企业版范围();
  口子.收着 = true; model.calls = []; model.n = 0;
  await prisma.user.create({ data: { id: 我, email: "t0827@example.invalid", name: "编造甲", password: "x", role: "ADMIN" } });
  await prisma.entMember.create({ data: { userId: 我, bizRole: "director" } });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 我 } });
  await prisma.project.create({ data: { name: "编造项目一", customerId: c.id, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育" } });
  await prisma.channel.create({ data: { name: "编造渠道一", channelOwnerId: 我 } });
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

async function 问(calls: typeof model.calls, answer: string) {
  model.calls = [...calls]; model.answer = answer;
  let 屏 = "";
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: "帮我看看", 原话: "帮我看看", user: { id: 我, name: "编造甲" }, b }, { onToken: (t) => { 屏 += t; }, onReset: () => { 屏 = ""; } }));
  expect(屏).toBe(r.text); // 屏上流出来的 = 落库、复制用的那份
  return r;
}
const 几句 = (s: string) => s.split(别线公海没算句).length - 1;
const 签约 = { name: "query_metric", args: { metric: "contract_amount" } };
const 查项目 = { name: "query_records", args: { 表: "项目", 只计数: true } };

it.each([
  ["签约", 签约], ["渠道排名", { name: "list_channels", args: { sortBy: "签约额" } }], ["查项目表", 查项目],
])("%s：模型没说，程序补在末尾", async (_n, 调) => {
  expect((await 问([调], "一共 1 个。")).text).toBe(`一共 1 个。\n\n${别线公海没算句}`);
});
it("公海一个项目都没查到也补：有没有别线项目不能从这句看出来", async () => {
  expect(几句((await 问([{ name: "list_projects", args: { pooled: true, phase: "订单" } }], "公海里没有。")).text)).toBe(1);
});
it("同一轮两个工具都带说明，只补一句；模型说过同义的不重复", async () => {
  expect(几句((await 问([签约, 查项目], "一共 1 个。")).text)).toBe(1);
  const 说过 = "一共 1 个。别业务线的公海项目不在这个数里。";
  expect((await 问([签约], 说过)).text).toBe(说过);
});
it("口子没收着、没查过数据、答的是看不到：都不补", async () => {
  expect((await 问([签约], "这个我看不到，没法回答。")).text).not.toContain(别线公海没算句);
  expect((await 问([], "你好，有什么要查的？")).text).not.toContain(别线公海没算句);
  口子.收着 = false;
  expect((await 问([签约], "一共 1 个。")).text).toBe("一共 1 个。");
});
it("出了建议卡不补", async () => {
  const r = await 问([签约, { name: "propose_project_followup", args: { project: "编造项目一", content: "电话聊了报价，对方下周给答复", reason: "用户要求" } }], "拟好了，你点确认才会改。");
  expect(r.proposals.length).toBeGreaterThan(0);
  expect(r.text).not.toContain(别线公海没算句);
});
it("同义判断：只认说了别的线、公海、没算进来的整句", () => {
  for (const s of ["不含别的业务线在公海的项目。", "其他业务线的公海项目没统计进来", 别线公海没算句]) expect.soft(说过别线没算(s), s).toBe(true);
  for (const s of ["公海里有 3 个项目，没有别的了。", "别的业务线有 2 个人。公海项目不多。", "别业务线的公海客户不含电话", "别的线没有在公海放项目。"]) expect.soft(说过别线没算(s), s).toBe(false);
  expect(补别线句(别线公海没算句, true)).toBe(别线公海没算句);
});
