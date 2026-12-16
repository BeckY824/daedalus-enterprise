/**
 * 269-1：首页 AI 业绩总数和「没算 N 单」同口径，都套项目起算日（E-1372 全站统一）。
 * 固定年份、不依赖今天。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { getBusiness } from "@/lib/business";
import { runQuery, type 签约组成 } from "@/lib/report-run";
import { 签约组成回答 } from "@/lib/agent/metric-parts";
import { 统计起算key } from "@/lib/enterprise/stats-start";

const 日 = (s: string) => new Date(`${s}T00:00:00+08:00`);
let 管 = "", 甲 = "", 客户 = "";
const 建 = (name: string, createdAt: string, o: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId: 甲, creatorId: 甲, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", createdAt: 日(createdAt), ...o } as never });
const 问 = async () => {
  const b = await getBusiness();
  const 组成: 签约组成 = { 按项目: true, 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 没填签约日期: 0, 笔们: [] } as never;
  const 单 = await 以谁的身份(管, () => runQuery({ metric: "contract_count", groupBy: null, from: "2001-05-01", to: "2001-05-28" }, b, undefined, undefined, 组成));
  const 答 = await 以谁的身份(管, () => 签约组成回答(组成, false, false, { 我: 管 }));
  return { 总数: 单[0]?.value ?? 0, 答 };
};
const 设起算 = async (d: string | null) => { await setSetting(统计起算key, d); invalidateSettingsCache(); 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = async (key: string, role: string, biz: string) => {
    const x = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: x.id, bizRole: biz, line: null } });
    return x.id;
  };
  管 = await u("dir", "ADMIN", "director"); 甲 = await u("s1", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000009", salesOwnerId: 甲 } })).id;
  await 建("起算前补了日期", "2001-01-10", { signDate: 日("2001-05-02") });
  await 建("起算前没填", "2001-01-11");
  await 建("起算后补了日期", "2001-03-10", { signDate: 日("2001-05-03") });
  await 建("起算后没填", "2001-03-11");
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("269-1 AI 业绩总数与没算同口径套起算日", () => {
  it("设起算日：起算前补了日期的不进总数、起算前没填的不进没算；起算后没填 = 没算 1；答话写明从哪天起算", async () => {
    await 设起算("2001-02-01");
    const r = await 问();
    expect(r.总数).toBe(1);
    expect(r.答.没算进业绩的笔数).toBe(1);
    expect(String(r.答.没算进业绩的说明)).toContain("2001-02-01");
  });
  it("不设起算日：总数含两单补了日期的、两单没填都报没算", async () => {
    await 设起算(null);
    const r = await 问();
    expect(r.总数).toBe(2);
    expect(r.答.没算进业绩的笔数).toBe(2);
    expect(String(r.答.没算进业绩的说明)).not.toContain("起算");
  });
});
