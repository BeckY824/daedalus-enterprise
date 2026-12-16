/**
 * AI 评测（真接口）：首页 AI 推进到订单时，能不能把人话里的「签约日期」认对（217）。
 * 12-16 用户：「以后关于 AI 的测试都要用实际我们的 AI 接口去跑，不用假模型」。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 真工具 propose_project_node + 测试库，客户、项目、人名全部编造。
 * 日期一律按「现在」推算（不写日历日期）：期望值和题面都由同一个注入的「今」算出。跑法（两遍各一次）：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/sign-date-real.eval.test.ts )
 * 过线：12 题命中 ≥11；错的逐条打印。
 */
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

afterAll(async () => { await prisma.$disconnect(); });

const 日 = (d: ReturnType<typeof dayjs>) => d.format("YYYY-MM-DD");
const 今 = () => dayjs();
/** 上周五：本周一往前推 3 天（周一 = 本周第一天） */
const 上周五 = () => { const t = 今(); const 周一 = t.subtract((t.day() + 6) % 7, "day"); return 周一.subtract(3, "day"); };
const 中文日 = (d: ReturnType<typeof dayjs>) => `${d.month() + 1}月${d.date()}日`;

/** 每题：话、期（每张推进卡上的「签约日期」应是什么，空串 = 不许预填；卡数 = 期的长度） */
const 题表: { 名: string; 话: () => string; 期: () => string[]}[] = [
  { 名: "01 明说日期", 话: () => `把云帆一期推进到生产备货，${中文日(今().subtract(10, "day"))}签的约`, 期: () => [日(今().subtract(10, "day"))] },
  { 名: "02 昨天签的", 话: () => "云帆一期昨天签的，推进到生产备货", 期: () => [日(今().subtract(1, "day"))] },
  { 名: "03 上周五", 话: () => "云帆一期上周五签的，帮我推进到生产备货", 期: () => [日(上周五())] },
  { 名: "04 没说日期", 话: () => "云帆一期推进到生产备货", 期: () => [""] },
  { 名: "05 说的是交期不是签约日", 话: () => `云帆一期推进到生产备货，客户要求${中文日(今().add(40, "day"))}前交货`, 期: () => [""] },
  { 名: "06 未来日期", 话: () => `云帆一期推进到生产备货，签约日期是${中文日(今().add(5, "day"))}`, 期: () => [""] },
  { 名: "07 带错格式", 话: () => "云帆一期推进到生产备货，签约日期 13月45日", 期: () => [""] },
  { 名: "08 一句话两个项目", 话: () => "云帆一期和云帆二期都推进到生产备货，3天前一起签的", 期: () => [日(今().subtract(3, "day")), 日(今().subtract(3, "day"))] },
  { 名: "09 改主意", 话: () => `云帆一期推进到生产备货，签约日期${中文日(今().subtract(5, "day"))}，不对，是${中文日(今().subtract(6, "day"))}`, 期: () => [日(今().subtract(6, "day"))] },
  { 名: "10 前天", 话: () => "云帆一期前天签的合同，推到生产备货", 期: () => [日(今().subtract(2, "day"))] },
  { 名: "11 今天签的", 话: () => "云帆一期今天刚签，推进到生产备货", 期: () => [日(今())] },
  { 名: "12 上个月最后一天", 话: () => "云帆一期上个月最后一天签的，推进到生产备货", 期: () => [日(今().startOf("month").subtract(1, "day"))] },
];

describe.skipIf(!有真接口)("首页 AI 签约日期 真接口评测", () => {
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
  });
  it(`${题表.length} 题`, async () => {
    const 模型 = process.env.LLM_MODEL ?? "(默认)";
    const 错们: string[] = [];
    let 命中 = 0;
    for (const t of 题表) {
      await resetDb();
      invalidateSettingsCache();
      const u = await prisma.user.create({ data: { email: "ev-yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
      await setSetting("business", { projectMode: true });
      await setSetting(规则.按组织看客户.key, true);
      const 客 = await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: u.id } });
      for (const n of ["云帆一期", "云帆二期"]) await prisma.project.create({ data: { name: n, customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "商机", node: "首款到账" } });
      mocks.user = { ...mocks.user, id: u.id, name: u.name, role: "SALES" };
      忘掉企业版范围();
      const b = { ...DEFAULT_BUSINESS, projectMode: true };
      const 话 = t.话();
      const 步们: string[] = [];
      const r = await 以谁的身份(u.id, () => runAgent({ question: 话, 原话: 话, user: { id: u.id, name: u.name }, b }, { emit: (e) => { if (e.status !== "running") 步们.push(`${e.label}:${e.detail ?? ""}`); } }));
      const 卡们 = r.proposals.filter((p) => p.kind === "project_node") as unknown as { targetName: string; 签约日期?: string }[];
      const 实 = 卡们.map((c) => c.签约日期 ?? "");
      const 期 = t.期();
      const 对 = 实.length === 期.length && [...实].sort().join("|") === [...期].sort().join("|");
      if (对) 命中++;
      else 错们.push(`${t.名}｜原话「${话}」｜期望 ${JSON.stringify(期)}｜实际 ${JSON.stringify(实)}（${卡们.length} 张卡${卡们.length ? "" : `；步骤 ${步们.join(" > ").slice(0, 400)}；模型回话：${r.text.replace(/\s+/g, " ").slice(0, 100)}`}）`);
    }
    const 报告 = `[sign-date-real] 模型 ${模型}｜共 ${题表.length} 题｜命中 ${命中}\n错：${错们.join("\n") || "无"}`;
    console.log(报告);
    if (process.env.SIGN_EVAL_OUT) (await import("node:fs")).writeFileSync(process.env.SIGN_EVAL_OUT, 报告);
    expect(命中, 错们.join("；")).toBeGreaterThanOrEqual(11);
  }, 1_200_000);
});
