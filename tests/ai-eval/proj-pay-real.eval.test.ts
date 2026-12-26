/**
 * AI 评测（真接口）：首页 AI 问某个项目回款多少，销售、总管理、财务各 5 遍，不许答成 0 或查不到（T-1227）。没有 LLM_API_KEY 整档跳过；样本全部编造。
 * 跑法：( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/proj-pay-real.eval.test.ts )
 */
import { appendFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { 北京时刻 } from "../helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 规则 } from "@/lib/enterprise/rules";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
const 记 = (x: string) => { console.log(x); if (process.env.EVAL_LOG) appendFileSync(process.env.EVAL_LOG, x + "\n"); };
const 问们 = ["青禾线回款多少", "青禾线项目回款多少", "青禾回款多少", "帮我看下青禾线这个项目回了多少款", "编造甲公司的青禾线项目回款多少"];

describe.skipIf(!有真接口)("按项目问回款 真接口评测", () => {
  beforeEach(async () => { vi.stubEnv("CRM_ENTERPRISE", "1"); await resetDb(); invalidateSettingsCache(); 忘掉企业版范围(); });
  it("三种角色各 5 问", async () => {
    const 人: Record<string, { id: string; name: string }> = {};
    for (const [k, 名, bizRole, role] of [["sales", "测试销售", "sales", "SALES"], ["gm", "测试总管理", "director", "ADMIN"], ["fin", "测试财务", "admin", "SALES"]] as const) {
      const u = await prisma.user.create({ data: { email: k, name: 名, title: "员", role, password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole } });
      人[k] = { id: u.id, name: u.name };
    }
    开票列表财务.add(人.fin.id);
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 造 = async (name: string, 客: string, 款: number[], 起: number) => {
      const c = await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: 人.sales.id } });
      const p = await prisma.project.create({ data: { name, customerId: c.id, ownerId: 人.sales.id, creatorId: 人.sales.id, phase: "订单", node: "生产备货", amount: 2000, currency: "CNY" } as never });
      for (const [i, amount] of 款.entries()) await prisma.entProjectPayment.create({ data: { projectId: p.id, amount, currency: "CNY", paidAt: new Date(北京时刻("2000-01-01 08:00").getTime() + (起 + i) * 86400000), userId: 人.sales.id } as never });
    };
    await 造("青禾线", "编造甲公司", [1000, 50], 10);
    await 造("远山单", "编造乙公司", Array.from({ length: 60 }, () => 7), 200);
    const 错们: string[] = [];
    for (const k of ["sales", "gm", "fin"]) for (const [i, 话] of 问们.entries()) {
      invalidateSettingsCache(); 忘掉企业版范围();
      const u = 人[k];
      const r = await 以谁的身份(u.id, () => runAgent({ question: 话, 原话: 话, user: u, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
      const 文 = r.text.replace(/\*/g, "").replace(/\s+/g, " ");
      const 对 = /(?<!\d)1,?050(?!\d)/.test(文) && !/查不到|未找到|没查到|没有查到|回款(是|为)?\s*[¥￥]?\s*0(?![\d,.])/.test(文);
      记(`[${对 ? "对" : "错"}] ${k} 第${i + 1}遍「${话}」：${文.slice(0, 500)}`);
      if (!对) 错们.push(`${k} ${i + 1}`);
    }
    记(`[proj-pay-real] 模型 ${process.env.LLM_MODEL ?? "(默认)"}｜15 次｜错 ${错们.length}`);
    expect(错们).toEqual([]);
  }, 1_200_000);

  it("名字相近的两位客户、外币到账，各 3 问", async () => {
    const u = await prisma.user.create({ data: { email: "gm", name: "测试总管理", title: "员", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 造 = async (name: string, 客: string, amount: number, currency: string) => {
      const c = await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: u.id } });
      const p = await prisma.project.create({ data: { name, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", amount: 2000, currency: "CNY" } as never });
      await prisma.entProjectPayment.create({ data: { projectId: p.id, amount, currency, paidAt: 北京时刻("2000-01-11 08:00"), userId: u.id } as never });
    };
    await 造("春单", "编造丙", 130, "CNY");
    await 造("秋单", "编造丙二店", 970, "CNY");
    await 造("云杉", "编造丁公司", 300, "CNY");
    await 造("云杉二期", "编造戊公司", 700, "USD");
    const 题 = [
      { 类: "相近客户", 话: ["编造丙回款多少", "客户编造丙回了多少款", "帮我查下编造丙的回款"], 对: (文: string) => /(?<![\d,])130(?![\d,])/.test(文) && /(?<![\d,])970(?![\d,])/.test(文) && !/1,?100(?!\d)/.test(文) },
      { 类: "外币到账", 话: ["云杉回款多少", "云杉项目回了多少款", "帮我查下云杉的回款"], 对: (文: string) => /(?<![\d,])300(?![\d,])/.test(文) && /(?<![\d,])700(?![\d,])/.test(文) },
    ];
    const 错们: string[] = [];
    for (const { 类, 话: 们, 对: 判 } of 题) for (const [i, 话] of 们.entries()) {
      invalidateSettingsCache(); 忘掉企业版范围();
      const r = await 以谁的身份(u.id, () => runAgent({ question: 话, 原话: 话, user: { id: u.id, name: u.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
      const 文 = r.text.replace(/\*/g, "").replace(/\s+/g, " ");
      const 对 = 判(文);
      记(`[${对 ? "对" : "错"}] ${类} 第${i + 1}遍「${话}」：${文.slice(0, 500)}`);
      if (!对) 错们.push(`${类} ${i + 1}`);
    }
    记(`[proj-pay-real] 相近客户 / 外币 6 次｜错 ${错们.length}`);
    expect(错们).toEqual([]);
  }, 1_200_000);
});
