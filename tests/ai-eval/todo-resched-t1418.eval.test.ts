/**
 * AI 评测（真接口）：T-1418。一段聊天里一件改期、一件新的事：出两张计划卡，只有改期那件带改期标记。
 * 没有 LLM_API_KEY 整档跳过；走 runAgent 真入口 + 测试库，样本全编造，日子按固定时钟相对算。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/todo-resched-t1418.eval.test.ts )
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 北京日 } from "../helpers/beijing-date";

const b = { ...DEFAULT_BUSINESS, projectMode: true };
const T0 = 1_800_000_000_000;

describe.skipIf(!有真接口)("T-1418 真接口评测", () => {
  let 我 = { id: "", name: "" };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(T0));
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    const u = await prisma.user.create({ data: { email: "sales", name: "测试销售", title: "员", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    我 = { id: u.id, name: u.name };
    const c = await prisma.customer.create({ data: { name: "编造公司", phone: "", salesOwnerId: u.id, followStatus: "跟进中" } });
    const 明天 = new Date(`${北京日(new Date(T0 + 864e5))}T10:00:00+08:00`);
    await prisma.project.create({ data: { name: "项目甲", customerId: c.id, ownerId: u.id, creatorId: u.id, nextStepText: "上门拜访", nextStepAt: 明天 } });
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  afterAll(() => prisma.$disconnect());

  it("两张计划卡，只有上门那张带改期标记", async () => {
    const q = "给编造公司记一下待办，聊天是：\n客户：上门能不能晚一天\n我：我先出报价给您，上门改到后天\n客户：好的";
    const r = await 以谁的身份(我.id, () => runAgent({ question: q, 原话: q, user: 我, b }));
    const 计划卡 = r.proposals.filter((p) => p.kind === "add_plan") as { subject: string; plannedAt: string; 改下一步?: unknown }[];
    console.log(JSON.stringify(计划卡));
    // 原来那条改了日子（钟点沿用，T-1445），没有多出同一件事的新待办；总条数不核
    const 上门卡 = 计划卡.filter((p) => p.subject.includes("上门"));
    expect(上门卡.map((p) => !!p.改下一步)).toEqual([true]);
    expect(计划卡.filter((p) => p.改下一步)).toHaveLength(1);
    expect(new Date(上门卡[0].plannedAt).getTime()).toBe(new Date(`${北京日(new Date(T0 + 2 * 864e5))}T10:00:00+08:00`).getTime());
  }, 180_000);
});
