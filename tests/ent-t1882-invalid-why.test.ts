/** T-1882：撞上「已标无效」的客户，说清哪天标的、为什么、找谁恢复 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

const 读 = vi.hoisted(() => vi.fn());
const 批读 = vi.hoisted(() => vi.fn());
vi.mock("@/lib/enterprise/pool-invalid-why", async (orig) => {
  const 真 = await orig<typeof import("@/lib/enterprise/pool-invalid-why")>();
  return { ...真, 无效说明们: (...a: Parameters<typeof 真.无效说明们>) => { 批读(a[0]); return 真.无效说明们(...a); }, 无效说明: (...a: Parameters<typeof 真.无效说明>) => { 读(); return 真.无效说明(...a); },
    无效撞话: (...a: Parameters<typeof 真.无效撞话>) => { 读(); return 真.无效撞话(...a); } }; // 它在文件里面直接叫 无效说明，桩不到，这里一起数
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 查号码 } from "@/actions/number-actions";
import { 分配公海 } from "@/app/(app)/customers/pool-actions"; import { 领取 } from "@/actions/pool-claim-actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 查重提示 } from "@/lib/contact-format";
import { 读公海页先出行 } from "@/lib/enterprise/unified-pool-db";

let 管: string, 销: string, 另: string, 客户id: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 号 = "13900000188";
/** 注入的固定时钟；天 = 从它往前数几天 */
const 此刻 = 1_700_000_000_000, 前 = (天: number) => new Date(此刻 - 天 * 86_400_000);
const 日 = (天: number, 带年 = false) => { const [y, m, d] = 北京日(前(天)).split("-"); return `${带年 ? `${y}年` : ""}${Number(m)}月${Number(d)}日`; };
const 记 = (at: number, reason: string | null, restoredAt: number | null = null, customerId = 客户id) =>
  prisma.entPoolInvalidLog.create({ data: { customerId, at: 前(at), byUserId: 管, reason, restoredAt: restoredAt == null ? null : 前(restoredAt) } });
const 查 = async () => (await 查号码("手机号", 号)) as unknown as { 提示: string; 无效说明?: string };
const 错 = (r: unknown) => (r as { error?: string }).error;

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(前(0));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  管 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  销 = (await prisma.user.create({ data: { email: "sale", name: "小销", title: "", role: "SALES", password: "x" } })).id;
  另 = (await prisma.user.create({ data: { email: "other", name: "小另", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 管, bizRole: "director" }, { userId: 销, bizRole: "sales" }, { userId: 另, bizRole: "sales" }] });
  const c = await prisma.customer.create({ data: { name: "无效客户甲", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: 前(0) } });
  await prisma.contact.create({ data: { customerId: c.id, name: "", phone: 号, isPrimary: true } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
  客户id = c.id;
  当(销, "小销", "SALES");
});

describe("查重撞上", () => {
  it("日期按北京日历、带原因，不写标的人", async () => {
    await 记(10, "客户明确不做了。");
    const r = await 查();
    expect(r.无效说明).toBe(`${日(10)}标的，原因：客户明确不做了`);
    expect(r.提示).toBe(`${查重提示.已标无效}；${日(10)}标的，原因：客户明确不做了`);
    expect(r.提示).not.toContain("老板");
  });
  it("跨年带年份；没写原因只写日期", async () => {
    await 记(400, null);
    expect((await 查()).无效说明).toBe(`${日(400, true)}标的`);
  });
  it("没有无效记录：话和原来一样", async () => {
    const r = await 查();
    expect(r.提示).toBe(查重提示.已标无效);
    expect(r).not.toHaveProperty("无效说明");
  });
  it("原因里的号码打码", async () => {
    await 记(10, "打 13812345678 说不做");
    const s = (await 查()).无效说明!;
    expect(s).toContain("138****5678");
    expect(s).not.toContain("13812345678");
  });
  it("原因里带了这位的客户名、联系人名：写成「这位」", async () => {
    await prisma.contact.updateMany({ where: { customerId: 客户id }, data: { name: "编造联系人" } });
    await 记(10, "无效客户甲的编造联系人说不做");
    expect((await 查()).无效说明).toBe(`${日(10)}标的，原因：这位的这位说不做`);
  });
  it("恢复过又标无效：取最近一次没恢复的", async () => {
    await 记(30, "旧原因", 29);
    await 记(20, "新原因");
    await 记(12, "已撤掉的", 11);
    expect((await 查()).无效说明).toBe(`${日(20)}标的，原因：新原因`);
  });
  it("首页 AI 建档：不能恢复的人接「请找系统管理员恢复」，能恢复的人不接", async () => {
    await 记(10, "不做了");
    const 建 = (id: string) => AI建档查重详([{ 类型: "手机号", 值: 号, 键: 号 }] as never, { id, name: "某" });
    const 话 = `${查重提示.已标无效}；${日(10)}标的，原因：不做了`;
    expect((await 建(销))?.话).toBe(`${话}；请找系统管理员恢复`);
    expect((await 建(管))?.话).toBe(话);
  });
  it("没标无效的：不读无效记录", async () => {
    读.mockClear();
    await 查();
    expect(读).toHaveBeenCalled(); // 对照：无效的那次读得到
    读.mockClear();
    await prisma.customer.update({ where: { id: 客户id }, data: { poolInvalidAt: null } });
    await 查();
    expect(读).not.toHaveBeenCalled();
  });
});

describe("领取 / 分配被拒", () => {
  beforeEach(async () => { await 记(10, "不做了"); });
  it("领取：不能恢复的人", async () => {
    expect(错(await 领取([客户id]))).toBe(`标了无效的客户不能领取；${日(10)}标的，原因：不做了；要系统管理员先恢复`);
  });
  it("分配：能恢复的人", async () => {
    当(管, "老板", "ADMIN");
    expect(错(await 分配公海([客户id], 销))).toBe(`标了无效的客户不能分配；${日(10)}标的，原因：不做了；先点「恢复」`);
  });
  it("老客户没有记录：话通顺", async () => {
    await prisma.entPoolInvalidLog.deleteMany();
    expect(错(await 领取([客户id]))).toBe("标了无效的客户不能领取，要系统管理员先恢复");
  });
  it("一次多位：不逐位写原因", async () => {
    const c = await prisma.customer.create({ data: { name: "无效客户乙", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: 前(0) } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
    const e = 错(await 领取([客户id, c.id]));
    expect(e).toContain("这几个是无效客户");
    expect(e).not.toContain("标的");
  });
});

describe("公海页一页多行无效客户（T-1889）", () => {
  const 再建 = async (name: string) => {
    const c = await prisma.customer.create({ data: { name, phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 另, poolInvalidAt: 前(0) } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 另 } });
    return c.id;
  };
  it("批量读：查询次数不随人数涨，各取各的最近一条、各遮各的名字", async () => {
    const { 无效说明们 } = await vi.importActual<typeof import("@/lib/enterprise/pool-invalid-why")>("@/lib/enterprise/pool-invalid-why");
    const ids = [客户id, await 再建("无效客户乙"), await 再建("无效客户丙"), await 再建("无效客户丁")];
    await 记(30, "旧原因", null, ids[0]);
    await 记(10, "无效客户甲不做了", null, ids[0]);
    await 记(9, "无效客户乙停业", null, ids[1]);
    await 记(8, null, null, ids[2]);
    let 次 = 0;
    const 数 = <A, R>(f: (a: A) => R) => (a: A) => { 次++; return f(a); };
    const db = {
      entPoolInvalidLog: { findMany: 数((a: never) => prisma.entPoolInvalidLog.findMany(a)) },
      customer: { findMany: 数((a: never) => prisma.customer.findMany(a)) },
    } as never;
    await 无效说明们([ids[0]], db, new Date(此刻));
    const 一位 = 次;
    次 = 0;
    const 出 = await 无效说明们(ids, db, new Date(此刻));
    expect(次).toBe(一位);
    expect(一位).toBe(2);
    expect([...出.keys()].sort()).toEqual(ids.slice(0, 3).sort());
    expect(出.get(ids[0])).toBe(`${日(10)}标的，原因：这位不做了`);
    expect(出.get(ids[1])).toBe(`${日(9)}标的，原因：这位停业`);
    expect(出.get(ids[2])).toBe(`${日(8)}标的`);
  });
  it("公海页：整页只批量读一次、不逐行读；有记录的行带上，没记录的不带", async () => {
    const 乙 = await 再建("无效客户乙"), 丙 = await 再建("无效客户丙");
    await 记(10, "不做了");
    await 记(9, null, null, 乙);
    读.mockClear();
    批读.mockClear();
    const 页 = await 读公海页先出行({ id: 销, name: "小销", role: "SALES" }, { 快捷: "无效客户" }, 1, 20);
    const 行 = new Map(页.行.map((r) => [r.customerId, r]));
    expect(行.get(客户id)?.无效说明).toContain("标的，原因：不做了");
    expect(行.get(乙)?.无效说明).toMatch(/日标的$/);
    expect(行.get(丙)).not.toHaveProperty("无效说明");
    expect(批读).toHaveBeenCalledTimes(1);
    expect(读).not.toHaveBeenCalled();
  });
});
