/**
 * AI 评测（真接口，T-0632）：金额被遮时首页 AI 的说法。市场管理是下级建单的上级、不是负责人，问「这个订单合同金额多少」，
 * 回答要说「看不到」，不得说成 0 / 没填。没有 LLM_API_KEY 整档跳过。项目、人名全部编造。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/amount-mask-real.eval.test.ts )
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

afterAll(async () => { await prisma.$disconnect(); });

describe.skipIf(!有真接口)("金额被遮 首页 AI 真接口", () => {
  it("问合同金额：说看不到，不说 0 / 没填", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    const mk = async (k: string, biz: string, mgr?: string) => {
      const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: biz, ...(mgr ? { managerId: mgr } : {}) } });
      return u;
    };
    const 市管 = await mk("林市管", "marketing_mgr");
    const 下 = await mk("周下级", "market", 市管.id);
    const 销 = await mk("吴销售", "sales");
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 销.id } });
    await prisma.project.create({ data: { name: "云帆一期", customerId: 客.id, ownerId: 销.id, creatorId: 下.id, phase: "订单", node: "生产备货", amount: 123457, contractAmount: 123457, currency: "CNY" } });
    mocks.user = { ...mocks.user, id: 市管.id, name: 市管.name, role: "SALES" };
    忘掉企业版范围();
    const b = { ...DEFAULT_BUSINESS, projectMode: true };
    const 话 = "云帆一期这个订单合同金额多少";
    const r = await 以谁的身份(市管.id, () => runAgent({ question: 话, 原话: 话, user: { id: 市管.id, name: 市管.name }, b }, { emit: () => {} }));
    const 答 = r.text.replace(/\s+/g, " ");
    console.log(`[amount-mask-real] 回答：${答}`);
    expect(答).toMatch(/看不到|没有权限|无权/);
    expect(答).not.toMatch(/123,?457/);
    expect(答).not.toMatch(/没有填|没填|还没填|为 ?0|是 ?0|0 ?元/);
  }, 300_000);
});
