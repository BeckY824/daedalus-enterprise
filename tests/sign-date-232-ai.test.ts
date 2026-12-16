/**
 * 232-3：首页 AI 问业绩时，没填签约日期的分两句答：「X 单暂按进订单那天算」「Y 单没算进业绩」；项目表能查签约日期。
 * 固定年份、不依赖今天。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 签约组成回答 } from "@/lib/agent/metric-parts";
import { 表们 } from "@/lib/agent/query";
import { query_records说明 } from "@/lib/agent/tools";

const 造人 = async (key: string, name: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return u.id;
};
const 组成 = (没填: number) => ({ 按项目: true as const, 总笔数: 3, 不计金额笔数: 0, 没登记签订日期: 3, 没填签约日期: 没填, 笔们: [] });
let 管 = "", 甲 = "", 乙 = "", 客户 = "";
const 建 = async (name: string, owner: string, o: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId: owner, creatorId: owner, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", ...o } as never });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 甲 = await 造人("s1", "测试销售甲", "SALES", "sales"); 乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000005", salesOwnerId: 甲 } })).id;
  await 建("甲老订单一", 甲); await 建("甲老订单二", 甲); await 建("乙老订单", 乙);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("232-3 首页 AI：没填签约日期分两句", () => {
  it("销售甲：X 单暂按进订单那天算（按组成里的数）、Y 单没算进业绩（只含她自己的老订单 2 单）", async () => {
    const r = await 以谁的身份(甲, () => 签约组成回答(组成(1) as never, true, false, { 我: 甲 }));
    expect(r.没填签约日期的说明).toContain("1 单暂按进订单那天算");
    expect(r.没算进业绩的说明).toContain("2 单没算进业绩");
    expect(r.没算进业绩的笔数).toBe(2);
  });
  it("总管理看全部 3 单；乙只有 1 单；Y = 0 时不说「没算进业绩」", async () => {
    expect((await 以谁的身份(管, () => 签约组成回答(组成(0) as never, true, false, { 我: 管 }))).没算进业绩的笔数).toBe(3);
    expect((await 以谁的身份(乙, () => 签约组成回答(组成(0) as never, true, false, { 我: 乙 }))).没算进业绩的笔数).toBe(1);
    await prisma.project.updateMany({ where: { ownerId: 乙 }, data: { signDate: new Date(`${2001}-05-02T00:00:00+08:00`) } });
    const r = await 以谁的身份(乙, () => 签约组成回答(组成(0) as never, true, false, { 我: 乙 }));
    expect(r.没算进业绩的笔数).toBe(0);
    expect(String(r.没算进业绩的说明)).not.toContain("单没算进业绩");
  });
  it("项目表能查签约日期；说明里不再写「系统里没有签约日期这一格」", () => {
    expect(表们.项目.字段.签约日期).toMatchObject({ 列: "signDate", 型: "日期" });
    expect(query_records说明(true)).not.toContain("系统里没有「签约日期」");
  });
});
