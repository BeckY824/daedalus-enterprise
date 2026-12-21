/**
 * T-0695：X³ 录新线索时查重命中「别业务线的公海客户」，get_customer 走只给客户名的分支（tools.ts 别线公海那条，
 * data 只有 id / name / 归属 / 说明，没有 profile），run.ts 记小卡时直接 d.profile.match → TypeError，
 * 这一步不在工具的 try 里，整轮抛出去，界面停在第 3 步「AI 这次没答上来」，建议卡也出不来。
 * 修后：这一步照常走完（步骤条标完成），模型拿着「只能看到客户名」接着出卡 / 作答，不给这位出小卡（没档案）。
 */
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { resetDb } from "./reset";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", decisions: 0 }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.decisions += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.decisions}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => {
    for (const ch of model.answer) token(ch);
    return model.answer;
  },
}));
// 公海按业务线开着、这位是别线的公海客户：只替换判定，get_customer 本身走真代码
const 别线 = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock("@/lib/enterprise/pool-line-view", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-line-view")>();
  return { ...m, 别线公海只给名: async (_u: string, ids: readonly string[]) => new Set(ids.filter((id) => 别线.ids.has(id))) };
});

beforeEach(async () => {
  await resetDb();
  model.calls = []; model.answer = ""; model.decisions = 0; 别线.ids = new Set();
});
afterAll(async () => { await prisma.$disconnect(); });

it("查重命中别线公海客户后 get_customer 不让整轮失败，下一步决策照常走、步骤标完成", async () => {
  const u = await prisma.user.create({ data: { id: "qa-0695", email: "qa0695@example.invalid", name: "QA", password: "unused", role: "SALES" } });
  const owner = await prisma.user.create({ data: { email: "qa0695b@example.invalid", name: "QB", password: "unused", role: "SALES" } });
  const c = await prisma.customer.create({ data: { name: "QA-0695别线公海公司", phone: "", salesOwnerId: owner.id } });
  await prisma.customerPool.create({ data: { customerId: c.id } });
  别线.ids.add(c.id);
  model.calls = [{ name: "get_customer", args: { id: c.id } }];
  model.answer = "这家在别业务线的公海里，可以新建一条线索。";
  const steps: { label: string; status: string }[] = [];
  const { runAgent } = await import("@/lib/agent/run");
  const r = await runAgent(
    { question: "新进来一个客户，公司名是QA-0695别线公海公司，自动分配", user: { id: u.id, name: "QA" }, b: DEFAULT_BUSINESS },
    { emit: (s: { label: string; status: string }) => steps.push(s) } as never,
  );
  expect(r.text).toBe(model.answer);
  // 拿到工具结果后还问了模型下一步（出卡 / 作答），不是在第 3 步就断掉
  expect(model.decisions).toBeGreaterThanOrEqual(2);
  const gc = steps.filter((s) => s.label.startsWith("get_customer"));
  expect(gc.at(-1)?.status).toBe("done");
  // 只给了名字、没档案：不出这位的小卡
  expect(r.customers).toEqual([]);
});
