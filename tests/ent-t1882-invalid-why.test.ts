/** T-1882：撞上「已标无效」的客户，说清哪天标的、为什么、找谁恢复 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 查重提示 } from "@/lib/enterprise/contact-format";

let 管: string, 销: string, 另: string, 客户id: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 号 = "13900000188";
const 时 = (s: string) => new Date(s);
const 记 = (at: string, reason: string | null, restoredAt: string | null = null, customerId = 客户id) =>
  prisma.entPoolInvalidLog.create({ data: { customerId, at: 时(at), byUserId: 管, reason, restoredAt: restoredAt ? 时(restoredAt) : null } });
const 查 = async () => (await 查号码("手机号", 号)) as unknown as { 提示: string; 无效说明?: string };
const 错 = (r: unknown) => (r as { error?: string }).error;

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(时("2031-03-20T04:00:00Z"));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  管 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  销 = (await prisma.user.create({ data: { email: "sale", name: "小销", title: "", role: "SALES", password: "x" } })).id;
  另 = (await prisma.user.create({ data: { email: "other", name: "小另", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 管, bizRole: "director" }, { userId: 销, bizRole: "sales" }, { userId: 另, bizRole: "sales" }] });
  const c = await prisma.customer.create({ data: { name: "无效客户甲", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: new Date() } });
  await prisma.contact.create({ data: { customerId: c.id, name: "", phone: 号, isPrimary: true } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
  客户id = c.id;
  当(销, "小销", "SALES");
});

describe("查重撞上", () => {
  it("日期按北京日历、带原因，不写标的人", async () => {
    await 记("2031-03-04T17:00:00Z", "客户明确不做了。");
    const r = await 查();
    expect(r.无效说明).toBe("3月5日标的，原因：客户明确不做了");
    expect(r.提示).toBe(`${查重提示.已标无效}；3月5日标的，原因：客户明确不做了`);
    expect(r.提示).not.toContain("老板");
  });
  it("跨年带年份；没写原因只写日期", async () => {
    await 记("2030-12-30T02:00:00Z", null);
    expect((await 查()).无效说明).toBe("2030年12月30日标的");
  });
  it("没有无效记录：话和原来一样", async () => {
    const r = await 查();
    expect(r.提示).toBe(查重提示.已标无效);
    expect(r).not.toHaveProperty("无效说明");
  });
  it("原因里的号码打码", async () => {
    await 记("2031-03-01T02:00:00Z", "打 13812345678 说不做");
    const s = (await 查()).无效说明!;
    expect(s).toContain("138****5678");
    expect(s).not.toContain("13812345678");
  });
  it("恢复过又标无效：取最近一次没恢复的", async () => {
    await 记("2031-01-02T02:00:00Z", "旧原因", "2031-01-03T02:00:00Z");
    await 记("2031-02-02T02:00:00Z", "新原因");
    await 记("2031-03-02T02:00:00Z", "已撤掉的", "2031-03-03T02:00:00Z");
    expect((await 查()).无效说明).toBe("2月2日标的，原因：新原因");
  });
  it("首页 AI 建档：不能恢复的人接「请找系统管理员恢复」，能恢复的人不接", async () => {
    await 记("2031-03-01T02:00:00Z", "不做了");
    const 建 = (id: string) => AI建档查重详([{ 类型: "手机号", 值: 号, 键: 号 }] as never, { id, name: "某" });
    const 话 = `${查重提示.已标无效}；3月1日标的，原因：不做了`;
    expect((await 建(销))?.话).toBe(`${话}；请找系统管理员恢复`);
    expect((await 建(管))?.话).toBe(话);
  });
  it("没标无效的：不读无效记录", async () => {
    const 读 = vi.spyOn(prisma.entPoolInvalidLog, "findFirst");
    await 查();
    expect(读).toHaveBeenCalled(); // 对照：无效的那次读得到
    读.mockClear();
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    await 查();
    expect(读).not.toHaveBeenCalled();
  });
});

describe("领取 / 分配被拒", () => {
  beforeEach(async () => { await 记("2031-03-01T02:00:00Z", "不做了"); });
  it("领取：不能恢复的人", async () => {
    expect(错(await 领取([客户id]))).toBe("标了无效的客户不能领取；3月1日标的，原因：不做了；请找系统管理员恢复");
  });
  it("分配：能恢复的人", async () => {
    当(管, "老板", "ADMIN");
    expect(错(await 分配公海([客户id], 销))).toBe("标了无效的客户不能分配；3月1日标的，原因：不做了；先点「恢复」");
  });
  it("老客户没有记录：话通顺", async () => {
    await prisma.entPoolInvalidLog.deleteMany();
    expect(错(await 领取([客户id]))).toBe("标了无效的客户不能领取，请找系统管理员恢复");
  });
  it("一次多位：不逐位写原因", async () => {
    const c = await prisma.customer.create({ data: { name: "无效客户乙", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: new Date() } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
    const e = 错(await 领取([客户id, c.id]));
    expect(e).toContain("这几个是无效客户");
    expect(e).not.toContain("标的");
  });
});
