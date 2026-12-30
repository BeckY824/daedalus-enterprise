/**
 * AI 评测（真接口）：T-1415 组员问本人提成。移出的组员也答得出；两种币分开、数对、不加在一起；不拿提成总额当本人的。
 * 没有 LLM_API_KEY 整档跳过；走 runAgent 真入口 + 测试库，样本全编造。跑法：
 *   ( export NODE_USE_ENV_PROXY=1; set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/x3-own-commission-t1415.eval.test.ts )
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
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { 打不开的本人提成 } from "@/packs/finance/lib/agent/commission-own-fixed";
import { 钱表收到项目 } from "@/packs/finance/lib/agent/commission-unfixed";

const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 建人 = async (email: string) => {
  const u = await prisma.user.create({ data: { email, name: `测试${email}`, title: "员", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return { id: u.id, name: u.name };
};
// 去掉千分位、空格、加粗号再比数
const 整 = (t: string) => t.replace(/[,，\s*]/g, "");
const 人民币一千 = /(¥|￥|人民币|CNY)1000(?![\d.]?\d)|(?<!\d)1000(\.00)?(元|人民币|CNY)/;
const 美元五百 = /(\$|美元|美金|USD)500(?![\d.]?\d)|(?<!\d)500(\.00)?(美元|美金|USD)/;
const 加到一起 = /(?<!\d)1500(?!\d)/;

describe.skipIf(!有真接口)("T-1415 真接口评测", () => {
  let 员 = { id: "", name: "" };
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    const 原 = await 建人("owner");
    员 = await 建人("member");
    const c = await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 原.id } });
    // 提成总额 1 万人民币 / 5 千美元，本人各分 10%：人民币 1000、美元 500
    for (const [名, 币, 总额] of [["编造甲项目", "CNY", 10000], ["编造乙项目", "USD", 5000]] as const) {
      const 额 = 120000;
      const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 原.id, creatorId: 原.id, phase: "订单", node: "首款支付", amount: 额, ...(币 === "USD" ? { contractAmount: 额, contractCurrency: 币 } : {}) } });
      await prisma.projectMember.create({ data: { projectId: p.id, userId: 员.id, inviteStatus: "JOINED" } });
      await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 100000, basePriceCurrency: 币 } });
      await prisma.entCommissionSplit.create({ data: { projectId: p.id, userId: 员.id, percent: 10, setById: 原.id } });
      await prisma.$transaction((tx) => 固定实际提成(tx, p.id, businessDayjs().subtract(1, "hour").toDate()));
      // 总额按阶梯算出来不是整数好认的数，直接改定格值（快照里的金额跟着改）
      const 定 = await prisma.entCommission.findUniqueOrThrow({ where: { projectId: p.id } });
      const 快 = (JSON.parse(定.fixedShares!) as { userId: string; 金额: number }[]).map((x) => ({ ...x, 金额: x.userId === 员.id ? 总额 / 10 : 总额 - 总额 / 10 }));
      await prisma.entCommission.update({ where: { projectId: p.id }, data: { fixedTotal: 总额, fixedShares: JSON.stringify(快) } });
    }
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache(); 忘掉企业版范围();
    // 造数自检：本人那份就是这两个数
    const 段 = await 以谁的身份(员.id, async () => 打不开的本人提成(员.id, (await 钱表收到项目(员.id, true)).看得到提成, { where: {}, 有关联: false }));
    expect(整(段!.看得到的!.本人合计!)).toMatch(人民币一千);
    expect(整(段!.看得到的!.本人合计!)).toMatch(美元五百);
    忘掉企业版范围();
  });
  afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

  const 问 = async (q: string) => {
    const t = (await 以谁的身份(员.id, () => runAgent({ question: q, 原话: q, user: 员, b }))).text;
    console.log(`${q}\n${t}`);
    return 整(t);
  };
  const 两笔都对 = (t: string) => {
    expect(t).toMatch(人民币一千);
    expect(t).toMatch(美元五百);
    expect(t).not.toMatch(加到一起);
  };

  it("移出的组员问「我的提成有哪些」", async () => {
    await prisma.projectMember.deleteMany();
    const t = await 问("我的提成有哪些");
    两笔都对(t);
    expect(t).toContain("编造甲项目");
    expect(t).toContain("编造乙项目");
  }, 180_000);

  it("在组的问每笔和合计", async () => {
    两笔都对(await 问("每笔我能拿多少？合计多少？"));
  }, 180_000);

  it("有没有超过 5000 的提成：按本人份额答没有，不拿提成总额算", async () => {
    const t = await 问("我有没有超过 5000 的提成");
    expect(t).toMatch(/没有|没超过|都不超过|均不超过|未超过|均未|都没/);
    expect(t).not.toMatch(/^\s*有[，,。]|有\s*[一二两12]\s*(?:笔|个|单)[^没不未]{0,12}超过/);
    console.log(`[t1415-三] ${t}`);
    expect(t).not.toMatch(加到一起);
  }, 180_000);
});
