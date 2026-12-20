/**
 * AI 评测（真接口）：T-0638 首页 AI 被问「怎么做某件事」要答出入口和按钮名，不答「我没法直接做」。
 * 没有 LLM_API_KEY 整档跳过；走 runAgent 真入口 + 真工具 + 测试库，姓名全部编造。每题 2 遍，全中才过。
 * 跑法：( export NODE_USE_ENV_PROXY=1; set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/howto-real.eval.test.ts )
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
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { await prisma.$disconnect(); });

/** 必有：每组里至少一个词出现（组与组之间都要满足） */
const 题表: { 名: string; 话: string; 必有: string[][] }[] = [
  { 名: "新建客户", 话: "怎么新建一个客户", 必有: [["新建 ▾", "新建▾", "「新建」"], ["新建客户"]] },
  { 名: "放回公海", 话: "怎么把客户放回公海", 必有: [["退回公海"], ["更多操作", "客户列表", "勾选", "勾"]] },
  { 名: "记沟通", 话: "怎么记一条沟通", 必有: [["记一条沟通", "新建沟通"], ["客户详情", "详情"]] },
];
const 没法 = /没法直接|无法直接|不能直接|没办法直接/;

describe.skipIf(!有真接口)("首页 AI 操作类问答 真接口评测", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  it("3 题 × 2 遍", async () => {
    const 错们: string[] = [];
    let 命中 = 0, 总 = 0;
    for (const t of 题表) for (let i = 1; i <= 2; i++) {
      总++;
      await resetDb();
      invalidateSettingsCache();
      const u = await prisma.user.create({ data: { email: "ht-sales", name: "示例销售", title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
      await setSetting("business", { projectMode: true });
      mocks.user = { ...mocks.user, id: u.id, name: "示例销售", role: "SALES" };
      忘掉企业版范围();
      const b = { ...DEFAULT_BUSINESS, projectMode: true };
      const r = await 以谁的身份(u.id, () => runAgent({ question: t.话, 原话: t.话, user: { id: u.id, name: "示例销售" }, b }));
      const 缺 = t.必有.filter((组) => !组.some((w) => r.text.includes(w)));
      const 推 = 没法.test(r.text);
      if (!缺.length && !推) 命中++;
      else 错们.push(`${t.名}#${i}｜缺 ${缺.map((g) => g.join("/")).join("；") || "无"}｜推脱 ${推}｜回话：${r.text.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    console.log(`[howto-real] 模型 ${process.env.LLM_MODEL ?? "(默认)"}｜共 ${总}｜命中 ${命中}\n错：${错们.join("\n") || "无"}`);
    expect(命中, 错们.join("；")).toBe(总);
  }, 1_200_000);
});
