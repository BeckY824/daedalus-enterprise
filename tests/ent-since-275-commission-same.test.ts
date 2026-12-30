/**
 * 275：设了统计起算日，提成、开票、结算不受影响（设置页确认框写了这句，这里用数字钉住）。
 * 同一条件的两个订单项目（建档都在起算日之前）：设起算日前固定一个，设起算日后固定另一个，提成合计相同、且不为空。固定远期年份。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";

const 年 = 2099;
let 老板 = "";
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
});
afterAll(() => prisma.$disconnect());

const 造单 = async (名: string, 手机: string) => {
  const c = await prisma.customer.create({ data: { name: 名, phone: 手机, salesOwnerId: 老板, createdAt: new Date(Date.UTC(年, 0, 5, 4)) } });
  const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 老板, creatorId: 老板, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", createdAt: new Date(Date.UTC(年, 0, 6, 4)) } });
  await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 80000 } });
  return p.id;
};
const 固定后合计 = async (id: string) => {
  await prisma.$transaction((tx) => 固定实际提成(tx, id, new Date(Date.UTC(年, 5, 1, 4))));
  return (await prisma.entCommission.findUniqueOrThrow({ where: { projectId: id } })).fixedTotal;
};

describe("设起算日前后提成数相同（275）", () => {
  it("建档在起算日之前的订单，设起算日前后固定的提成合计一样", async () => {
    const 甲 = await 造单("甲", "13900000031");
    const 前 = await 固定后合计(甲);
    expect(前).not.toBeNull();
    await setSetting(统计起算key, `${年}-03-10`); invalidateSettingsCache(); 忘掉企业版范围();
    const 乙 = await 造单("乙", "13900000032");
    expect(await 固定后合计(乙)).toBe(前);
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 甲 } })).fixedTotal).toBe(前);
  });
});
