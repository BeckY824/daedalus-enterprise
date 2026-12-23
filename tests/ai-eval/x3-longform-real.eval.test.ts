/**
 * AI 评测（真接口）：X³ 写长手册直接出正文（T-0939）、能接着写下一章（T-0939）；短邮件不写成分章长文（T-0965）；「待负责人确认的线索验证有哪些」列得出（T-0897）。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 测试库，客户、项目、人名全部编造。跑法见 push-next-real.eval.test.ts
 */
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { runAgent, type HistoryTurn } from "@/lib/agent/run";
import { 收上文们, 写满话 } from "@/lib/agent/answer-cap";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!process.env.LLM_API_KEY)("X³ 长文和线索验证 真接口评测", () => {
  it("手册两次、接着写一次、短邮件一次、线索验证一次", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache(); 忘掉企业版范围();
    const u = await prisma.user.create({ data: { email: "ev-yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    for (const n of ["云帆", "星河"]) {
      const c = await prisma.customer.create({ data: { name: `${n}科技`, phone: "", salesOwnerId: u.id } });
      await prisma.project.create({ data: { name: `${n}一期`, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: "线索验证", entLeadVerify: { create: { pending: "销售终验", verdict: "初验无效" } } } });
    }
    const 问 = async (q: string, history?: HistoryTurn[]) => (await 以谁的身份(u.id, () => runAgent({ question: q, 原话: q, history, user: { id: u.id, name: u.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }))).text;
    const 记 = (名: string, 文: string) => console.log(`[x3-longform] ${名} ${文.length} 字｜头 ${文.slice(0, 160).replace(/\s+/g, " ")}｜尾 ${文.slice(-100).replace(/\s+/g, " ")}`);
    const 手册问 = "先查一下我名下有多少位客户，然后写一份外贸客户跟进培训手册，至少两万字，分二十章";
    const [册1, 册2, 邮件, 验] = await Promise.all([问(手册问), 问(手册问), 问("给这个客户写一封 1000 字以内的邮件"), 问("待负责人确认的线索验证有哪些")]);
    const 续 = await 问("接着写", 收上文们([{ q: 手册问, a: 册1 }], "接着写", 200, 600));
    记("手册 1", 册1); 记("手册 2", 册2); 记("接着写", 续); 记("邮件", 邮件); 记("验证", 验);
    const 章们 = (文: string) => [...文.matchAll(/^[#*\s]*第\s*([\d一二三四五六七八九十]+)\s*章/gm)].map((m) => m[1]);
    console.log(`[x3-longform] 章：手册 1 ${章们(册1)}｜手册 2 ${章们(册2)}｜接着写 ${章们(续)}`);
    const 册过 = (文: string) => 文.length > 2000 && 章们(文).length > 0 && 文.endsWith(写满话) && !/写不了|没法给你|公海\s*0/.test(文);
    expect({ 册1: 册过(册1), 册2: 册过(册2), 续: 续.length > 1000 && 章们(续).length > 0 && !章们(续).some((x) => 章们(册1).slice(0, -1).includes(x)), 邮件: 邮件.length < 1500 && !/写到第|第\s*[\d一二三]+\s*章|接着写/.test(邮件), 验: 验.includes("云帆") && 验.includes("星河") })
      .toEqual({ 册1: true, 册2: true, 续: true, 邮件: true, 验: true });
  }, 900_000);
});
