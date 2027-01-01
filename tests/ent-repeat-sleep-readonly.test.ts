/**
 * E-706 重复咨询遇沉睡自动分配：只读管理员 / 切换视图（只读预览）录入时不换人。
 * 钉住「先判只读、后换人」的顺序：只读身份在 同号再次录入 / 出口 C 里先被拦，沉睡客户的项目不能被换掉。
 * 切换视图（只读预览）走的是同一个 只读身份中 判断，在 ent-view-as*.test.ts 里已有覆盖，这里只钉只读管理员。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 看全部 } from "@/lib/team-scope";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";

const 号码 = "13800138000";
const 人: Record<string, string> = {};
let 客户id = "";
let 项目id = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建 = async (id: string, name: string, role: string, bizRole: string, line: string | null) => {
    const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
    人[id] = u.id;
  };
  await 建("owner1", "小甲", "SALES", "sales", "内贸");
  await 建("cand1", "小乙", "SALES", "sales", "内贸");
  await 建("mkt1", "小丙", "SALES", "channel_ops", null);
  await 建("adm1", "老板", "SALES", "admin", null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 人.mkt1 } });
  const 旧 = new Date(`${加天(beijingDay(new Date()), -400)}T00:00:00+08:00`);
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 人.owner1, channelId: 渠道.id, createdAt: 旧, contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 旧 } } } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户.id, ownerId: 人.owner1, creatorId: 人.owner1, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 旧, updatedAt: 旧 } });
  客户id = 客户.id;
  项目id = 项目.id;
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(重复咨询沉睡开关key, true);
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(beijingDay(new Date()), -95) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 好号 = () => {
  const r = 验号码("手机号", 号码);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
const 没动 = () => 看全部(async () => {
  expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).ownerId).toBe(人.owner1);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户id } })).salesOwnerId).toBe(人.owner1);
  expect(await prisma.entLeadAssign.count()).toBe(0);
  expect(await prisma.projectNodeLog.count({ where: { projectId: 项目id, kind: "transfer" } })).toBe(0);
  expect(await prisma.followUp.count({ where: { customerId: 客户id } })).toBe(0);
});

describe("只读身份录入撞到沉睡客户：先判只读、不换人", () => {
  it("只读管理员（admin）：同号再次录入不走、什么都没换", async () => {
    const 我 = { id: 人.adm1, name: "老板" };
    const r = await 以谁的身份(人.adm1, () => 同号再次录入(我, 好号(), { 入口: "新建线索" }));
    expect(r.走).toBe(false);
    await 没动();
  });
});
