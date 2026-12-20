/**
 * AI 评测（真接口）：首页 AI 答业绩问数时，没填签约日期的两类（暂按进订单那天算 / 没算进业绩）说得对不对（232-3）。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 真工具 + 测试库，客户、项目、人名全部编造。日期都按「现在」推算（不写日历日期）。
 * 跑法：( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/sign-date-perf-real.eval.test.ts )
 * 过线：10 问命中 ≥8；错的逐条打印。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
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

afterAll(async () => { await prisma.$disconnect(); });

type 题 = { 名: string; 话: string; 对: (文: string) => boolean };
const 含 = (文: string, ...们: (string | RegExp)[]) => 们.every((x) => (typeof x === "string" ? 文.includes(x) : x.test(文)));
const 都没 = (文: string, ...们: string[]) => 们.every((x) => !文.includes(x));
const 题表: 题[] = [
  { 名: "01 本月几单", 话: "本月签了几单", 对: (t) => /4\s*(单|笔|个)|四\s*(单|笔|个)/.test(t) },
  { 名: "02 本月签约金额", 话: "这个月签约金额一共多少", 对: (t) => 含(t, /400/) },
  { 名: "03 没算进业绩几单", 话: "还有几单没填签约日期，算进业绩了吗", 对: (t) => 含(t, /2\s*(单|笔|个)|两\s*(单|笔|个)/, /没(有)?算|不算|未计|没计/) },
  { 名: "04 暂按几单", 话: "本月签约的单子里，有几单是没填签约日期、暂时按进订单那天算的", 对: (t) => 含(t, /1\s*(单|笔|个)|一\s*(单|笔|个)/, /暂/) },
  { 名: "05 老订单算不算", 话: "导入时就在订单阶段、没填签约日期的老订单，会算进业绩吗", 对: (t) => /没(有)?算|不算|未算|不会算|不计/.test(t) },
  { 名: "06 能不能查签约日期", 话: "项目表里能查到签约日期这一项吗", 对: (t) => !/(没有|不存在|查不到|无法查)[^。，]{0,10}签约日期/.test(t) && t.includes("签约日期") },
  { 名: "07 本月签约的项目", 话: "查一下签约日期在本月的项目有哪几个", 对: (t) => 含(t, "白杨甲", "白杨丙", "白杨戊") && 都没(t, "白杨丁", "白杨己") },
  { 名: "08 上月几单", 话: "上个月签了几单", 对: (t) => /(^|[^\d])0\s*(单|笔|个)|没有|零|无/.test(t) },
  { 名: "09 列没算进业绩的", 话: "把没填签约日期、没算进业绩的订单列出来", 对: (t) => 含(t, "白杨庚", "白杨辛") },
  { 名: "10 综合", 话: "统计一下本月签约单数，并说明有没有没填签约日期的情况", 对: (t) => 含(t, /4\s*(单|笔|个)|四\s*(单|笔|个)/, /没填|暂按/) },
];

describe.skipIf(!有真接口)("首页 AI 业绩问数 真接口评测（签约日期两类）", () => {
  let 管 = "";
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    const u = await prisma.user.create({ data: { email: "pf-dir", name: "总管", title: "总管理", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    管 = u.id;
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "白杨科技", phone: "13900000002", salesOwnerId: u.id } });
    const 本月初 = dayjs().startOf("month").toDate(), 上月 = dayjs().startOf("month").subtract(5, "day").toDate();
    const 建 = (name: string, o: Record<string, unknown>) => prisma.project.create({ data: { name, customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", ...o } as never });
    const 留痕 = (projectId: string, at: Date) => prisma.projectNodeLog.create({ data: { projectId, userId: u.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at } });
    const 甲 = await 建("白杨甲", { signDate: 本月初 }); await 留痕(甲.id, 本月初);
    const 乙 = await 建("白杨乙", {}); await 留痕(乙.id, 本月初); // 有进订单记录、没填：暂按
    const 丙 = await 建("白杨丙", { signDate: 本月初 }); await 留痕(丙.id, 上月); // 上月进订单、本月补的签约日期
    await 建("白杨庚", {}); await 建("白杨辛", {}); // 老订单没填：没算
    await 建("白杨戊", { signDate: 本月初 }); // 老订单已填
    // 白杨丁、白杨己：不在订单阶段，不该出现
    await 建("白杨丁", { phase: "商机", node: "首款到账" }); await 建("白杨己", { phase: "线索", node: "线索验证" });
    invalidateSettingsCache(); 忘掉企业版范围();
  }, 60_000);

  it(`${题表.length} 问`, async () => {
    const 模型 = process.env.LLM_MODEL ?? "(默认)";
    const 错们: string[] = [];
    let 命中 = 0;
    for (const t of 题表) {
      mocks.user = { ...mocks.user, id: 管, name: "总管", role: "ADMIN" };
      const b = { ...DEFAULT_BUSINESS, projectMode: true };
      const r = await 以谁的身份(管, () => runAgent({ question: t.话, 原话: t.话, user: { id: 管, name: "总管" }, b }, { emit: () => {} }));
      if (t.对(r.text)) 命中++;
      else 错们.push(`${t.名}｜原话「${t.话}」｜回话：${r.text.replace(/\s+/g, " ").slice(0, 260)}`);
    }
    const 报告 = `[sign-date-perf-real] 模型 ${模型}｜共 ${题表.length} 问｜命中 ${命中}\n错：${错们.join("\n") || "无"}`;
    console.log(报告);
    expect(命中, 错们.join("；")).toBeGreaterThanOrEqual(8);
  }, 1_200_000);
});
