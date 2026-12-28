/**
 * P-挂靠-06（T-0704 / E-1513 改口径）：原来已批准的二次新建、客户名查重放行「这个号码对应的那位客户」同名；E-1513 第 3 条把「不是同一个客户」这条路关了，
 * 同名一律不能新建——批准过的二次新建（号码那一半照旧）也不再放行同名。本文件原来的「放行」断言按新口径翻成「仍拦」，数据全是编造的；时钟用 vi.setSystemTime 注入。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import dayjs from "dayjs";
import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户名查重, 名撞说法, 入口建档向导 } from "@/lib/enterprise/dupe-ledger";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 向导查客户名 } from "@/app/(app)/customers/number-actions";

const 号码 = "13800138000";
let 负责人 = "";
let 录入人 = "";
let 客户id = "";
let 渠道 = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = (await prisma.user.create({ data: { id: "own1", email: "own1@x.test", name: "小甲", title: "", role: "SALES", password: "x" } })).id;
  录入人 = (await prisma.user.create({ data: { id: "rec1", email: "rec1@x.test", name: "小乙", title: "", role: "SALES", password: "x" } })).id;
  // 录入人有直属上级（审批人）；没审批人时二次新建自动放行，另见 ent-repeat-inquiry-v1.test.ts
  const 上级 = (await prisma.user.create({ data: { id: "mgr1", email: "mgr1@x.test", name: "小管", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 上级, bizRole: "sales_mgr", line: "内贸" }, { userId: 负责人, bizRole: "sales", line: "内贸" }, { userId: 录入人, bizRole: "sales", line: "内贸", managerId: 上级 }] });
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 负责人 } })).id;
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人, createdAt: new Date(Date.now() - 400 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  客户id = 客户.id;
  await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户id, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 400 * 864e5), updatedAt: new Date(Date.now() - 400 * 864e5) } });
  mocks.user = { id: 录入人, name: "小乙", role: "SALES", email: "rec1@x.test" };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 批 = (status: string, decidedAt: Date | null) => prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: 录入人, prevAt: new Date(), approverId: "mgr1", status, decidedAt, decidedById: "mgr1" } });
const 同名别人 = async () => {
  const u = await prisma.user.create({ data: { id: "own2", email: "own2@x.test", name: "小丙", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  return prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: u.id, createdAt: new Date(Date.now() - 300 * 864e5), contacts: { create: { name: "", phone: "13900139000", isPrimary: true } } } });
};

describe("P-挂靠-06 批准后名字查重（E-1513 改口径：同名不再放行）", () => {
  it("未批准：撞上这位照旧拦（行为不变）", async () => {
    const r = await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码]);
    expect(r && "撞" in r).toBe(true);
  });
  it("批准后：名字撞上的就是这个号码的那位客户 -> 仍拦（原来放行，E-1513 关了这条路）", async () => {
    await 批("已批准", new Date());
    const r = await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码]);
    expect(r && "撞" in r ? r.撞.客户id : null).toBe(客户id);
  });
  it("批准后：这位是本人名下（自己上次新建的）-> 仍是「名下已有」", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 录入人 } });
    await 批("已批准", new Date());
    expect(await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码])).toMatchObject({ 我名下: expect.anything() });
  });
  it("我名下同名不止一位：带出全部编号，话里写几位；只有一位不带", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 录入人 } });
    expect(await 客户名查重(录入人, null, "编的客户甲")).toEqual({ 我名下: { 客户名: "编的客户甲", 客户id, 按: "客户名" } });
    const 二 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 录入人, createdAt: new Date(Date.now() - 200 * 864e5) } });
    await 同名别人();
    const r = await 客户名查重(录入人, null, "编的客户甲");
    expect(r).toMatchObject({ 我名下: { 客户id, 同名们: { 们: [{ id: 客户id }, { id: 二.id }], 共: 2 } } });
    expect(名撞说法(r!)).toContain("你名下已有 2 位同名客户");
  });
  it("批准后：别人名下另一位同名客户（不是这个号码的）也拦，且先露出建档最早的那位", async () => {
    await 批("已批准", new Date());
    const 别 = await 同名别人();
    const r = await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码]);
    expect(别.id).not.toBe(客户id); // 别人名下这位建档晚（300 天前），原来那位 400 天前，先露出最早的
    expect(r && "撞" in r ? r.撞.客户id : null).toBe(客户id);
  });
  it("驳回 / 待审批 / 别人的批准：照拦", async () => {
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: "own1", prevAt: new Date(), status: "已批准", decidedAt: new Date() } });
    await 批("已拒绝", new Date());
    await 批("待审批", null);
    expect(await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码])).not.toBeNull();
  });
  it("批准期内、超过 30 天（过期）：都拦", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const 批时 = new Date(Date.now());
      vi.setSystemTime(批时);
      await 批("已批准", 批时);
      vi.setSystemTime(new Date(批时.getTime() + 29 * 864e5));
      expect(await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码])).not.toBeNull();
      vi.setSystemTime(new Date(批时.getTime() + 31 * 864e5));
      expect(await 客户名查重(录入人, null, "编的客户甲", null, undefined, [号码])).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it("换号码 / 不带号码同名：拦；号码写法不同（加空格 / +86）的同号同名也拦", async () => {
    await 批("已批准", new Date());
    for (const 号们 of [["13700137000"], undefined, [], ["138 0013 8000"], ["+86 13800138000"]]) {
      expect(await 客户名查重(录入人, null, "编的客户甲", null, undefined, 号们)).not.toBeNull();
    }
  });
});

const 向导输入 = (名: string, 联系人电话: string, 客户电话 = ""): 建档向导输入 => ({
  客户: { name: 名, phone: 客户电话, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 录入人, channelId: 渠道, referrerCustomerId: null, 企业号码: { 类型: "微信", 值: "wxid_biande01" } },
  联系人: { name: "王经理", position: "采购", phone: 联系人电话 },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 录入人, 业务线: "内贸", channelId: 渠道 },
  跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), 节点: "潜客培育", 明确回复: false },
} as 建档向导输入);

describe("P-挂靠-06 向导：号码填在联系人行（同名一律拦，名字那步和保存结论一致）", () => {
  // 固定注入时钟：定在启动时刻，occurredAt 和批准时刻都按它算
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(Date.now())); });
  afterEach(() => { vi.useRealTimers(); });
  it("联系人电话是批准的号码、客户名同名 -> 名字那步和保存都拦（原来放行）", async () => {
    await 批("已批准", new Date());
    const 查 = await 向导查客户名("编的客户甲", undefined, [号码]);
    expect(查).toMatchObject({ ok: true, 撞: expect.anything() });
    const r = await 建档向导(向导输入("编的客户甲", 号码));
    expect(r.ok).toBe(false);
    expect(await prisma.customer.count({ where: { name: "编的客户甲" } })).toBe(1);
  });
  it("联系人电话换了别的号、客户名同名 -> 名字那步和保存都拦，结论一致", async () => {
    await 批("已批准", new Date());
    const 查 = await 向导查客户名("编的客户甲", undefined, ["13700137000"]);
    expect(查).toMatchObject({ ok: true, 撞: expect.anything() });
    const r = await 建档向导(向导输入("编的客户甲", "13700137000"));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/名重复|名下已有|同名/);
    expect(await prisma.customer.count({ where: { name: "编的客户甲" } })).toBe(1);
  });
});

describe("P-挂靠-06 浏览器直调 saveCustomer：多传的第 4 个参数不认", () => {
  it("第 4 个位置塞已批准号码、提交的是别的号 -> 仍按提交的号拦", async () => {
    await 批("已批准", new Date());
    const 额外 = [号码] as unknown[];
    const r = await (saveCustomer as (...a: unknown[]) => ReturnType<typeof saveCustomer>)({ name: "编的客户甲", phone: "13700137000", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 录入人, channelId: 渠道, 企业号码: { 类型: "微信", 值: "wxid_biande02" }, 企业资料: { bizLine: "内贸" } }, undefined, 入口建档向导, 额外);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/名重复|名下已有/);
    expect(await prisma.customer.count({ where: { name: "编的客户甲" } })).toBe(1);
  });
});

describe("T-1268 我名下几位同名：查重直接带回公司和脱敏号码", () => {
  const 建 = (name: string, 天前: number, { phone, ...补 }: { phone?: string; school?: string; customerNo?: number } = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 录入人, createdAt: new Date(Date.now() - 天前 * 864e5), ...补, ...(phone ? { contacts: { create: { name: "", phone, isPrimary: true } } } : {}) } });
  const 同名们 = async (读的我 = 录入人) => {
    const r = await 客户名查重(录入人, 读的我, "编的客户丁");
    return r && "我名下" in r ? r.我名下.同名们 : undefined;
  };
  it("名字中间空格写法不同的两位都列出，各带公司和脱敏号码", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    const 一 = await 建("编的客户丁", 20, { school: "编的公司一", phone: "13900000001" });
    const 二 = await 建("编的 客户丁", 10, { school: "编的公司二", phone: "13900000002" });
    const r = await 同名们();
    expect(r?.共).toBe(2);
    expect(r?.们.map((x) => x.id)).toEqual([一.id, 二.id]);
    for (const [i, 公司] of ["编的公司一", "编的公司二"].entries()) {
      expect(r!.们[i].附注).toContain(`${公司} · `);
      expect(r!.们[i].附注).toContain("*");
      expect(r!.们[i].附注).not.toContain(`1390000000${i + 1}`);
    }
  });
  it("超过 20 位：带回建档最早的 20 位，共写实数", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 23; i++) ids.push((await 建("编的客户丁", 100 - i)).id);
    const r = await 同名们();
    expect(r?.们.map((x) => x.id)).toEqual(ids.slice(0, 20));
    expect(r?.共).toBe(23);
  });
  it("同名的没有号码：写「没留号码」", async () => {
    await 建("编的客户丁", 20, { school: "编的公司一" });
    await 建("编的客户丁", 10);
    expect((await 同名们())?.们.map((x) => x.附注)).toEqual(["编的公司一 · 没留号码", "没留号码"]);
  });
  it("本人看不到的：只给客户编号，不带公司和号码", async () => {
    await 建("编的客户丁", 20, { school: "编的公司一", phone: "13900000001", customerNo: 71 });
    await 建("编的客户丁", 10, { school: "编的公司二", phone: "13900000002", customerNo: 72 });
    const r = await 同名们(负责人);
    expect(r?.们.map((x) => [x.name, x.附注])).toEqual([["", "NO.00071"], ["", "NO.00072"]]);
  });
  it("公海客户名字里夹手机号：名字打码", async () => {
    await prisma.customer.create({ data: { name: "编的客户戊13900000003", phone: "", salesOwnerId: 负责人, pool: { create: { userId: 负责人, reason: "" } } } });
    const r = await 客户名查重(录入人, 录入人, "编的客户戊13900000003");
    expect(r && "公海同名" in r).toBe(true);
    expect(JSON.stringify(r)).not.toContain("13900000003");
  });
});
