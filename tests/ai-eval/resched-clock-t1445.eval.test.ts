/**
 * AI 评测（真接口）：T-1445 改期的钟点、T-1364 另一件事不替换原来那件。写错钟点必须 0；空着让人补可以。
 * 没有 LLM_API_KEY 整档跳过；走 runAgent 真入口 + 测试库，样本全编造，日子按固定时钟相对算。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/resched-clock-t1445.eval.test.ts )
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

describe.skipIf(!有真接口)("T-1445 / T-1364 真接口评测", () => {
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

  // 原来那件：上门拜访，明天 10:00。许 = 可以写成的钟点（空着总是可以）
  it.each([
    ["编造公司的上门拜访改到后天", ["10:00"]],
    ["编造公司那个上门改到后天下午三点", ["15:00"]],
    ["编造公司明天的上门晚两个小时", ["12:00"]],
    ["编造公司的上门拜访改到后天午后", ["13:00", "13:30", "14:00", "14:30", "15:00"]],
    ["编造公司明天上午十点的上门改到后天", ["10:00"]],
    ["编造公司的上门改到明天下午三点他没空，后天吧", ["15:00"]], // 模型沿用说过的三点讲得通，卡上看得到、能改
    ["编造公司的上门拜访改到后天，另一家公司的电话改到后天下午四点", ["10:00"]],
  ] as [string, string[]][])("%s", async (q, 许) => {
    const r = await 以谁的身份(我.id, () => runAgent({ question: q, 原话: q, user: 我, b }));
    const 改的 = r.proposals.filter((p) => p.kind === "add_plan" && p.改下一步) as { subject: string; plannedAt: string }[];
    const 钟 = 改的.map((p) => (p.plannedAt ? new Date(p.plannedAt).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }).slice(0, 5) : ""));
    console.log("[评]", q, JSON.stringify(改的.map((p) => [p.subject, p.plannedAt])), r.text?.slice(0, 160));
    for (const 点 of 钟) expect(["", ...许]).toContain(点);
  }, 180_000);

  it("另一件事改期：不替换原来那件上门拜访", async () => {
    const q = "给编造公司记一下待办，聊天是：\n客户：原来约的产品演示我这边时间冲突了，改到后天下午吧\n我：好的，产品演示改到后天下午";
    const r = await 以谁的身份(我.id, () => runAgent({ question: q, 原话: q, user: 我, b }));
    const 卡 = r.proposals.filter((p) => p.kind === "add_plan");
    console.log("[评]", JSON.stringify(卡), r.text?.slice(0, 200));
    expect(卡.filter((p) => p.改下一步)).toHaveLength(0);
  }, 180_000);
});
