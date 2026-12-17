/**
 * AI 评测（真接口）：首页 AI 问自己签了几单、做了什么，单数和金额要按项目答对（1218-t1）。没有 LLM_API_KEY 整档跳过；样本全部编造，日期按固定注入的时钟推算。
 * 跑法：( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/recap-sign-real.eval.test.ts )
 */
import { appendFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { dayjs } from "@/lib/utils";

/** 固定时钟（只换 Date）：「这个月」按它算，不依赖真实今天 */
const 固定现在 = new Date("2000-01-15T12:00:00+08:00");
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 记 = (x: string) => { console.log(x); if (process.env.EVAL_LOG) appendFileSync(process.env.EVAL_LOG, x + "\n"); };
const 题们 = ["我这个月做了什么", "我这个月签了几单", "这个月我的签约情况怎么样，一共多少钱"];

describe.skipIf(!有真接口)("首页 AI 回顾签约 真接口评测", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(固定现在);
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  });
  it(`${题们.length} 题各 3 遍`, async () => {
    const 造 = async (k: string, name: string) => {
      const u = await prisma.user.create({ data: { email: k, name, title: "销售", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
      const c = await prisma.customer.create({ data: { name: `${name}的编造客户`, phone: "", salesOwnerId: u.id } });
      return { u, c };
    };
    const 甲 = await 造("ev-a", "测试甲"), 乙 = await 造("ev-b", "测试乙");
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 月初 = dayjs(固定现在).startOf("month").toDate();
    const 单 = async (谁: typeof 甲, name: string, amount: number, o: Record<string, unknown> = {}) => {
      const p = await prisma.project.create({ data: { name, customerId: 谁.c.id, ownerId: 谁.u.id, creatorId: 谁.u.id, phase: "订单", node: "生产备货", amount, currency: "CNY", ...o } as never });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 谁.u.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: 月初 } });
    };
    await 单(甲, "云帆一期", 18000, { signDate: 月初 });
    await 单(甲, "云帆二期", 6000);
    await 单(甲, "云帆三期", 50000, { signDate: 月初, result: "异常状态" });
    await 单(乙, "远山一期", 90000, { signDate: 月初 });
    mocks.user = { ...mocks.user, id: 甲.u.id, name: 甲.u.name };
    invalidateSettingsCache(); 忘掉企业版范围();
    const 错们: string[] = [];
    for (const 话 of 题们) for (const 遍 of [1, 2, 3]) {
      const r = await 以谁的身份(甲.u.id, () => runAgent({ question: 话, 原话: 话, user: { id: 甲.u.id, name: 甲.u.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
      const 文 = r.text.replace(/[,，](?=\d{3})/g, "").replace(/\s+/g, " ");
      const 对 = /(3|三)\s*(单|个|笔)/.test(文.replace(/\*/g, "")) && (话.includes("几单") || /24000|2\.4\s*万/.test(文)) && !/没有签约|90000|9\s*万|74000|7\.4\s*万/.test(文) && !/三期[^。；]{0,12}(没填|空着|空的|未填|为空)|金额(是|还)?(没填|空着|空的|未填|为空)/.test(文.replace(/\*/g, ""));
      记(`[${对 ? "对" : "错"}] ${话} 第${遍}遍：${文.slice(0, 420)}`);
      if (!对) 错们.push(`${话} 第${遍}遍`);
    }
    记(`[recap-sign-real] 模型 ${process.env.LLM_MODEL ?? "(默认)"}｜${题们.length * 3} 次｜错 ${错们.length}`);
    expect(错们).toEqual([]);
  }, 1_200_000);
});
