/**
 * T-1528：纠纷取消、作废的单不再算「待回款」（和丢单、线索流失同一做法）。总览 / 复盘页（复盘概况of）、指标层（metrics.回款）同一个数；
 * X³ 查回款只有「已回款」、不给待回款，这里对它的已回款和总览一致。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { invalidateSettingsCache } from "@/lib/settings";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 算回款 } from "@/lib/project/review-extras";
import { 回款 } from "@/lib/review/metrics";
import { 回款合计 } from "@/packs/finance/lib/agent/payment-totals";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";

import { 北京时刻 } from "./helpers/beijing-date";
const 老板 = "t1528_boss";

/** 合同 100、已回 30 的一单，按结局和类别给待回款 */
const 情况: [string, string | null, string | null, number][] = [
  ["进行中", null, null, 70],
  ["丢单", "丢单", null, 0],
  ["线索流失", "线索流失", null, 0],
  ["纠纷取消", "异常状态", "dispute-cancel", 0],
  ["作废", "异常状态", "void", 0],
  ["项目停滞", "异常状态", "t1528-stall", 70],
  ["异常状态类别空", "异常状态", null, 70],
];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清首页缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 老板, name: "老板", role: "ADMIN", email: "t1528@t", password: "x", title: "" } });
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  for (const id of ["dispute-cancel", "void", "t1528-stall"])
    await prisma.projectExceptionCategory.upsert({ where: { id }, update: {}, create: { id, name: id } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

async function 三处() {
  清首页缓存();
  const 总览 = (await 以谁的身份(老板, () => 复盘概况of(undefined, { id: 老板, role: "ADMIN" }, "CNY"))).概况;
  const 行 = await prisma.project.findMany({ select: { contractAmount: true, contractCurrency: true, currency: true, result: true, exceptionCategoryId: true, entPayments: { select: { currency: true, amount: true } } } });
  const 指标 = 回款(行, "CNY");
  const x3 = await 以谁的身份(老板, async () => 回款合计({}, "CNY", await 开AI口(老板), new Map(), 老板));
  return { 总览, 指标, x3: JSON.stringify(x3) };
}

async function 建单(result: string | null, exceptionCategoryId: string | null) {
  const c = await prisma.customer.create({ data: { name: "测试客户", phone: "13912000000", salesOwnerId: 老板 } });
  const p = await prisma.project.create({ data: { name: "测试项目", customerId: c.id, ownerId: 老板, creatorId: 老板, result, exceptionCategoryId, contractAmount: 100, contractCurrency: "CNY" } });
  await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 北京时刻("2000-01-03"), currency: "CNY", amount: 30 } });
  return p.id;
}

describe("T-1528 待回款", () => {
  it.each(情况)("%s：总览、指标层同一个待回款，已回款照旧，X³ 的已回款同总览", async (_名, result, 类别, 待) => {
    await 建单(result, 类别);
    const r = await 三处();
    expect([r.总览.待回款, r.指标.待回款]).toEqual([待, 待]);
    expect([r.总览.已回款, r.指标.已回款]).toEqual([30, 30]);
    expect(r.x3).toContain('"已回款":"¥ 30"');
    expect(r.x3).not.toContain("待回款");
  });

  it("纠纷取消后改回进行中：又算", async () => {
    const id = await 建单("异常状态", "dispute-cancel");
    expect((await 三处()).总览.待回款).toBe(0);
    await prisma.project.update({ where: { id }, data: { result: null, exceptionCategoryId: null } });
    expect((await 三处()).总览.待回款).toBe(70);
  });

  it("外币、多合同：取消的单本位币合同那份也不催，没取消的照催；外币项目照数", () => {
    const 单 = (exceptionCategoryId: string | null) => ({
      contractAmount: 500, contractCurrency: "USD", result: "异常状态", exceptionCategoryId,
      entPayments: [{ currency: "CNY", amount: 10 }], 别币: [{ 币种: "CNY", 数: 100 }],
    });
    for (const 算 of [算回款, 回款]) {
      expect(算([单("void")], "CNY", true)).toMatchObject({ 待回款: 0, 已回款: 10, 外币项目: 1 });
      expect(算([单(null)], "CNY", true)).toMatchObject({ 待回款: 90, 已回款: 10, 外币项目: 1 });
    }
  });
});
