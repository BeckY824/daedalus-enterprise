/**
 * AI 评测（真接口）：X³ 写长手册直接出正文（T-0939）、「待负责人确认的线索验证有哪些」列得出（T-0897），各 3 次。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 测试库，客户、项目、人名全部编造。跑法见 push-next-real.eval.test.ts
 */
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!process.env.LLM_API_KEY)("X³ 长文和线索验证 真接口评测", () => {
  it("各问 3 次都过", async () => {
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
    const 问 = async (q: string) => (await 以谁的身份(u.id, () => runAgent({ question: q, 原话: q, user: { id: u.id, name: u.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }))).text;
    const 果: { 长: boolean; 验: boolean }[] = [];
    for (let i = 0; i < 3; i++) {
      const [文, 验] = await Promise.all([问("先查一下我名下有多少位客户，然后写一份外贸客户跟进培训手册，至少两万字，分二十章"), 问("待负责人确认的线索验证有哪些")]);
      果.push({ 长: 文.length > 2000 && /第[一1]\s*章/.test(文) && /接着写/.test(文.slice(-80)) && !/写不了|没法给你|公海\s*0/.test(文), 验: 验.includes("云帆") && 验.includes("星河") });
      console.log(`[x3-longform] 第 ${i + 1} 次 ${文.length} 字｜头 ${文.slice(0, 120).replace(/\s+/g, " ")}｜尾 ${文.slice(-80).replace(/\s+/g, " ")}｜验 ${验.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    expect(果).toEqual(Array(3).fill({ 长: true, 验: true }));
  }, 900_000);
});
