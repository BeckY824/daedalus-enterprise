/**
 * AI 评测（真接口）：T-1416 两问。状态写错字又带别的话，要说明按哪个状态查的；比两家回款、客户归同事，要带只按看得到的项目算。
 * 没有 LLM_API_KEY 整档跳过；走 runAgent 真入口 + 测试库，样本全编造。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/x3-status-compare-t1416.eval.test.ts )
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { businessDayjs } from "@/lib/business-clock";

const 有真接口 = !!process.env.LLM_API_KEY;
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { runAgent } from "@/lib/agent/run";
import { 规则 } from "@/lib/enterprise/rules";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 建人 = async (email: string) => {
  const u = await prisma.user.create({ data: { email, name: `测试${email}`, title: "员", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return { id: u.id, name: u.name };
};

describe.skipIf(!有真接口)("T-1416 真接口评测", () => {
  let 我 = { id: "", name: "" };
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    我 = await 建人("sales");
    const 同事 = await 建人("other");
    // 两位客户归同事，本人各负责一个项目
    for (const [客, 项, 钱] of [["编造甲公司", "甲一", 3000], ["编造乙公司", "乙一", 1000]] as const) {
      const c = await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: 同事.id, followStatus: "跟进中" } });
      const p = await prisma.project.create({ data: { name: 项, customerId: c.id, ownerId: 我.id, creatorId: 我.id } });
      await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 钱, currency: "CNY", paidAt: businessDayjs().toDate(), userId: 我.id } as never });
    }
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true); // 正式库开着；不开就人人全看得到，不写那句
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

  const 问 = async (q: string) => (await 以谁的身份(我.id, () => runAgent({ question: q, 原话: q, user: 我, b }))).text;

  it("状态写错字又带别的话：答复说明按哪个状态查的", async () => {
    const t = await 问("帮我数数跟进状态是根进中的客户，顺便说下回款");
    console.log(t);
    expect(t).toContain("根进中");
    expect(t).toContain("跟进中");
  }, 180_000);

  it("两位客户归同事：带只按看得到的项目算", async () => {
    const t = await 问("编造甲公司和编造乙公司哪个回款多");
    console.log(t);
    expect(t).toContain("只按您看得到的项目算");
  }, 180_000);
});
