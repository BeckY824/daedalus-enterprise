/**
 * F-060 审后改：保存 / 单格改号撞上已有客户那句话（lib/enterprise/dupe-say.ts 撞号说法详）
 *   公海里的（含我自己退回的）：不露负责人、不提挂靠、不记台账；看不到的同事客户：话末指申请挂靠 + 记台账 + 带回 撞（弹窗摆 AttachEntry）；团队版（非企业版）：请找负责人
 *   AI 建档：同号协同已写进现有项目的，卡上不给挂靠、台账照记
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读的我 } from "@/lib/team-scope";
import { 撞号说法详, 撞到的字段 } from "@/lib/enterprise/dupe-say";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";

type 人 = { id: string; name: string };
let 甲: 人, 乙: 人, 老客户: string;
const 造人 = async (email: string, name: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name };
};
const 查 = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id }, select: 撞到的字段 });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  甲 = await 造人("jia", "小甲");
  乙 = await 造人("yi", "小乙");
  const 老板 = await 造人("boss", "老板", "ADMIN");
  await prisma.entMember.createMany({ data: [{ userId: 甲.id, bizRole: "sales" }, { userId: 乙.id, bizRole: "sales" }, { userId: 老板.id, bizRole: "director" }] });
  老客户 = (await prisma.customer.create({ data: { name: "老客户", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 甲.id } })).id;
});

describe("撞号说法详", () => {
  it("公海里我自己退回的（回避）：不露负责人、不提挂靠、不记台账、不带 撞", async () => {
    await prisma.customerPool.create({ data: { customerId: 老客户, userId: 甲.id } });
    const dup = await 查(老客户);
    忘掉企业版范围();
    const r = await 以谁的身份(甲.id, async () => 撞号说法详("邮箱 a@b.com", dup, await 读的我(defaultClient), "客户", 甲.id, { 类型: "邮箱", 值: "a@b.com" }));
    expect(r.话).toContain("公海");
    expect(r.话).not.toMatch(/小甲|挂靠|申请/);
    expect(r.撞).toBeUndefined();
    expect(await prisma.entDupeHit.count()).toBe(0);
  });

  it("公海里别人退回的：同样不露负责人、不给挂靠", async () => {
    await prisma.customerPool.create({ data: { customerId: 老客户, userId: 甲.id } });
    const dup = await 查(老客户);
    忘掉企业版范围();
    const r = await 以谁的身份(乙.id, async () => 撞号说法详("邮箱 a@b.com", dup, await 读的我(defaultClient), "客户", 乙.id, { 类型: "邮箱", 值: "a@b.com" }));
    expect(r.话).not.toMatch(/小甲|挂靠/);
    expect(r.撞).toBeUndefined();
    expect(await prisma.entDupeHit.count()).toBe(0);
  });

  it("企业版看不到的同事客户：不写客户名、话末指申请挂靠、记台账并带回 撞（外贸模板邮箱 / 微信 / 阿里 ID 那几条）", async () => {
    await setSetting(规则.按组织看客户.key, true);
    const dup = await 查(老客户);
    忘掉企业版范围();
    const r = await 以谁的身份(乙.id, async () => 撞号说法详("邮箱 a@b.com", dup, await 读的我(defaultClient), "客户", 乙.id, { 类型: "邮箱", 值: "a@b.com" }));
    expect(r.话).toBe("邮箱 a@b.com 已是同事名下的客户（小甲 · 销售成员 · 在职负责），请勿重复录入；请在确认卡里选这次是不是重复咨询");
    expect(r.撞).toMatchObject({ 键类型: "邮箱", 客户id: null, 负责人: { 姓名: "小甲" } });
    expect(r.撞?.撞号id).toBeTruthy();
    expect(JSON.stringify(r)).not.toContain("老客户");
    expect(await prisma.entDupeHit.count({ where: { userId: 乙.id, customerId: 老客户, keyType: "邮箱" } })).toBe(1);
  });

  it("不是企业版（团队版）：话末请找负责人，不提挂靠、不记台账", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    const dup = { ...(await 查(老客户)) };
    const r = await 撞号说法详("邮箱 a@b.com", dup, 乙.id, "客户", 乙.id, { 类型: "邮箱", 值: "a@b.com" });
    expect(r.话).toMatch(/请找负责人$/);
    expect(r.话).not.toContain("挂靠");
    expect(r.撞).toBeUndefined();
  });
});

describe("AI 建档 同号协同写进现有项目", () => {
  it("协同走了：卡上不给挂靠，撞号台账照记", async () => {
    // 甲名下有一个没结束的项目，乙录同一个手机号 → 同号协同写进现有项目
    const c = await prisma.contact.create({ data: { customerId: 老客户, name: "周", phone: "13700005678", isPrimary: true } });
    expect(c.id).toBeTruthy();
    await prisma.project.create({ data: { name: "老项目", customerId: 老客户, ownerId: 甲.id, creatorId: 甲.id, stage: "潜客培育" } as never }).catch(() => null);
    忘掉企业版范围();
    const 号 = { 类型: "手机号" as const, 值: "13700005678", 键: "13700005678" };
    const r = await 以谁的身份(乙.id, () => AI建档查重详([号 as never], 乙, { 入口: "AI建档", 内容: "测试" }));
    expect(r?.话).toContain("小甲");
    if (await prisma.entDupeHit.count({ where: { result: "写进现有项目" } })) expect(r).not.toHaveProperty("挂靠");
    else throw new Error("同号协同没走起来，用例前提不成立");
  });
});
