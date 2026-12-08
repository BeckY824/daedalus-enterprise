import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sc-boss", name: "总管理", role: "ADMIN" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/enterprise/phone-mask", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/enterprise/phone-mask")>()), 号码脱敏器: async () => (p: string | null) => p }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 开始完整导出, 读取完整导出批次, 校验完整导出, 导出客户 } from "@/app/(app)/customers/export-action";

/*
  11-25 待办：总管理导 1.5 万–2 万位客户失败（Prisma panic record.rs:69）。
  这里按「来源未填」和「不带筛选」两种条件，造 2500 位（可用 EXPORT_SCALE 调大量大体量试耗时）编造客户，
  走导出的数据组装函数（不走浏览器）：整批读完、指纹复核过、行数一位不差。
*/
const 位数 = Number(process.env.EXPORT_SCALE ?? 2500);
const id = (i: number) => `sc-${String(i).padStart(6, "0")}`;
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  await prisma.user.create({ data: { id: "sc-boss", name: "总管理", email: "sc-boss@local", password: "x", role: "ADMIN" } });
  await prisma.entMember.create({ data: { userId: "sc-boss", bizRole: "director" } });
  const at = new Date(Date.now() - 365 * 86_400_000);
  for (let s = 0; s < 位数; s += 2000) {
    const 段 = Array.from({ length: Math.min(2000, 位数 - s) }, (_, k) => s + k);
    await prisma.customer.createMany({ data: 段.map((i) => ({ id: id(i), name: `规模客户${i}`, phone: "", salesOwnerId: "sc-boss", createdAt: new Date(at.getTime() + i * 1000), updatedAt: at })) });
    await prisma.contact.createMany({ data: 段.map((i) => ({ id: `${id(i)}-c`, customerId: id(i), name: "联系人", phone: `138${String(i).padStart(8, "0")}`, isPrimary: true, createdAt: at })) });
    await prisma.followUp.createMany({ data: 段.map((i) => ({ id: `scf-${String(i).padStart(6, "0")}`, customerId: id(i), ownerId: "sc-boss", type: "PHONE", title: "回电", content: "内容", occurredAt: at, createdAt: at, updatedAt: at })) });
  }
}, 300_000);

async function 导全部(条件: Record<string, string>) {
  const start = await 开始完整导出(条件);
  const 指纹: { 类别: "客户" | "跟进"; 指纹: string }[] = [];
  const 数 = { 客户: 0, 跟进: 0 };
  for (const kind of ["客户", "跟进"] as const) {
    let cursor: string | undefined;
    do {
      const r = await 读取完整导出批次(条件, start.截止, kind, cursor);
      数[kind] += r.rows.length;
      指纹.push({ 类别: kind, 指纹: r.指纹 });
      cursor = r.游标 ?? undefined;
    } while (cursor);
  }
  await expect(校验完整导出(条件, start, 指纹)).resolves.toEqual({ ok: true });
  return 数;
}

for (const [名, 条件] of [["不带筛选", {}], ["来源未填", { channelId: "未填" }]] as const) {
  it(`总管理完整导出 ${名}：${位数} 位客户 + 跟进整批读完、复核过`, async () => {
    const t = Date.now();
    const 数 = await 导全部({ ...条件 });
    console.log(`[scale] ${名} ${位数} 位 耗时 ${Date.now() - t}ms 堆 ${Math.round(process.memoryUsage().heapUsed / 1e6)}MB rss ${Math.round(process.memoryUsage().rss / 1e6)}MB`);
    expect(数).toEqual({ 客户: 位数, 跟进: 位数 });
  }, 600_000);
  it(`旧的有界出口 导出客户 ${名}：${位数} 位不 panic`, async () => {
    const r = await 导出客户({ ...条件 });
    if (!r.ok) throw new Error(r.error);
    expect(r.rows).toHaveLength(位数);
    expect(r.跟进).toHaveLength(位数);
  }, 600_000);
}
