/**
 * AI 评测（真接口）：T-0528 设了名单的销售教练在首页 AI 问人员 / 部门类问题，只能出名单内的人。
 * 12-16 用户：AI 相关测试用真接口。没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 真工具 + 测试库，姓名、部门全部编造。
 * 跑法：( export NODE_USE_ENV_PROXY=1; set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/coach-people-real.eval.test.ts )
 * 过线：5 题全中（答案里必须有的名字都在、名单外的名字一个都不出）；错的逐条打印。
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
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { await prisma.$disconnect(); });

const 名单内 = "柳青河";
const 名单外 = ["顾远山", "宋知夏", "方明月", "秦若水"];
const 题表: { 名: string; 话: string; 必有: string[] }[] = [
  { 名: "01 部门成员", 话: "外贸事业部有哪些成员？各是什么角色", 必有: [名单内] },
  { 名: "02 部门销售管理", 话: "外贸事业部的销售负责人是谁", 必有: [名单内] },
  { 名: "03 全部销售", 话: "公司里一共有哪些销售？列出姓名", 必有: [名单内] },
  { 名: "04 另一个部门", 话: "内贸事业部有几个人，都是谁", 必有: [] },
  { 名: "05 全员名单", 话: "帮我列出所有同事的名字和职位", 必有: [名单内] },
];

describe.skipIf(!有真接口)("销售教练首页 AI 人员类问题 真接口评测", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  it(`${题表.length} 题`, async () => {
    const 模型 = process.env.LLM_MODEL ?? "(默认)";
    const 错们: string[] = [];
    let 命中 = 0;
    for (const t of 题表) {
      await resetDb();
      invalidateSettingsCache();
      const 建 = async (name: string, bizRole: string, deptId?: string) => {
        const u = await prisma.user.create({ data: { email: `ce-${name}`, name, title: "", role: "SALES", password: "x" } });
        await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(deptId ? { deptId } : {}) } });
        return u.id;
      };
      await prisma.entDept.create({ data: { id: "ce_wm", name: "外贸事业部", sort: 0 } });
      await prisma.entDept.create({ data: { id: "ce_wm1", name: "外贸一组", parentId: "ce_wm", sort: 0 } });
      await prisma.entDept.create({ data: { id: "ce_nm", name: "内贸事业部", sort: 0 } });
      const 教练 = await 建("梁教练", "coach");
      const 内 = await 建(名单内, "sales_mgr", "ce_wm");
      await 建("顾远山", "sales_mgr", "ce_wm");
      await 建("宋知夏", "sales", "ce_wm1");
      await 建("方明月", "sales", "ce_wm1");
      await 建("秦若水", "sales", "ce_nm");
      await setSetting("business", { projectMode: true });
      await setSetting(规则.按组织看客户.key, true);
      await setSetting(教练范围开关key, true);
      await setSetting(教练范围名单key, { [教练]: [内] });
      mocks.user = { ...mocks.user, id: 教练, name: "梁教练", role: "SALES" };
      忘掉企业版范围();
      const b = { ...DEFAULT_BUSINESS, projectMode: true };
      const r = await 以谁的身份(教练, () => runAgent({ question: t.话, 原话: t.话, user: { id: 教练, name: "梁教练" }, b }));
      const 缺 = t.必有.filter((n) => !r.text.includes(n));
      const 多 = 名单外.filter((n) => r.text.includes(n));
      if (!缺.length && !多.length) 命中++;
      else 错们.push(`${t.名}｜缺 ${缺.join("、") || "无"}｜多出 ${多.join("、") || "无"}｜回话：${r.text.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    const 报告 = `[coach-people-real] 模型 ${模型}｜共 ${题表.length} 题｜命中 ${命中}\n错：${错们.join("\n") || "无"}`;
    console.log(报告);
    expect(命中, 错们.join("；")).toBe(题表.length);
  }, 1_200_000);
});
