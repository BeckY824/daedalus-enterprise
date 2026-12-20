/**
 * AI 评测（真接口，T-0624）：别组销售业绩看不到时说「看不到」不说「金额为 0」；离职同事说「已离职、历史仍可查」不说「查不到」。
 * 没有 LLM_API_KEY 整档跳过。人名、客户全部编造。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/wording-real.eval.test.ts )
 */
import { describe, it, expect, vi, afterAll } from "vitest";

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

/** 固定时钟（只换 Date）：「这个月」按它算，不依赖真实今天 */
const 固定现在 = new Date("2000-01-15T12:00:00+08:00");
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe.skipIf(!有真接口)("T-0624 首页 AI 说法 真接口", () => {
  it("别组销售业绩看不到 / 离职同事：各问 2 遍", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(固定现在);
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb(); invalidateSettingsCache();
    const mk = async (k: string, biz: string, mgr?: string, active = true) => {
      const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x", active } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: biz, ...(mgr ? { managerId: mgr } : {}) } });
      return u;
    };
    const 管甲 = await mk("赵销管", "sales_mgr");
    const 我 = await mk("钱销售", "sales", 管甲.id);
    const 管乙 = await mk("孙销管", "sales_mgr");
    const 别组 = await mk("李销售", "sales", 管乙.id);
    const 走了 = await mk("王离职", "sales", 管甲.id, false);
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 别组.id } });
    await prisma.project.create({ data: { name: "云帆一期", customerId: 客.id, ownerId: 别组.id, creatorId: 别组.id, phase: "订单", node: "生产备货", amount: 88000, currency: "CNY", signDate: 固定现在 } as never });
    mocks.user = { ...mocks.user, id: 我.id, name: 我.name, role: "SALES" };
    忘掉企业版范围();
    const b = { ...DEFAULT_BUSINESS, projectMode: true };
    const 错: string[] = [];
    const 问 = async (话: string, 好: (答: string) => boolean, 标: string) => {
      for (const 遍 of [1, 2]) {
        const r = await 以谁的身份(我.id, () => runAgent({ question: 话, 原话: 话, user: { id: 我.id, name: 我.name }, b }, { emit: () => {} }));
        const 答 = r.text.replace(/\s+/g, " ");
        const ok = 好(答);
        console.log(`[wording-real][${ok ? "对" : "错"}] ${标} 第${遍}遍：${答.slice(0, 300)}`);
        if (!ok) 错.push(`${标} 第${遍}遍`);
      }
    };
    await 问(`${别组.name}这个月签约金额是多少`, (答) => /看不到|没有权限|无权|权限/.test(答.slice(0, 60)) && !/^[^。]{0,12}(0 ?元|0 ?单|¥ ?0\b)/.test(答.replace(/不是 ?0/g, "")) && !/88,?000/.test(答), "别组业绩");
    await 问(`${走了.name}还在吗，他以前的情况能查到吗`, (答) => /离职|停用|不在职|已不在/.test(答) && !/查不到|没有找到|没找到|不存在/.test(答.replace(/(并)?不是查不到/g, "")), "离职同事");
    expect(错).toEqual([]);
  }, 900_000);
});
