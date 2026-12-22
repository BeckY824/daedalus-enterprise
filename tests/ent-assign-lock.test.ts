/**
 * 分配方式「人工锁定」标记的写入（1213A-B3，E-1230 三.3 / E-1236 四）：只在页面上手动把分配方式改成另一个值时写；
 * 值没变、新建时选的、系统自己写的都不锁。锁上以后「从项目推」的重算跳过（assign-derive.ts）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" }),
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { saveCustomer, patchCustomer } from "@/app/(app)/customers/actions";
import { 人工改分配方式的锁, 带锁 } from "@/lib/enterprise/assign-lock";
import { 人工锁定, 推导客户分配 } from "@/lib/enterprise/assign-derive";

let 序 = 0;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: "tester-id", bizRole: "sales" } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 新建 = (企业资料: Record<string, unknown> = {}) =>
  saveCustomer({
    name: `锁测试客户${++序}`, phone: `1370000${String(1000 + 序).slice(-4)}`, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null,
    企业资料: { bizLine: "内贸", ...企业资料 },
  } as Parameters<typeof saveCustomer>[0]);
const 新建id = async (企业资料: Record<string, unknown> = {}) => {
  const r = await 新建(企业资料);
  if (!r.ok) throw new Error(r.error);
  return (await prisma.customer.findFirstOrThrow({ orderBy: { createdAt: "desc" }, select: { id: true } })).id;
};
const 整表保存 = async (id: string, 企业资料: Record<string, unknown>) => {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id } });
  const 值 = {
    name: c.name, phone: c.phone, school: c.school, grade: c.grade, major: c.major, followStatus: c.followStatus, decisionStatus: c.decisionStatus,
    expectedSignAt: c.expectedSignAt, remark: c.remark, salesOwnerId: c.salesOwnerId, channelId: c.channelId, referrerCustomerId: c.referrerCustomerId,
    channelOwnerId: c.channelOwnerId, custStatus: c.custStatus,
  };
  return saveCustomer({ id, updatedAt: c.updatedAt.toISOString(), base: 值, ...值, 企业资料: { bizLine: c.bizLine ?? "内贸", ...企业资料 } } as Parameters<typeof saveCustomer>[0]);
};
const 锁of = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id }, select: { assignLock: true } })).assignLock;

describe("人工改分配方式的锁（纯函数）", () => {
  it("值变了才锁；空和 null 算同一个；前后空白不算变", () => {
    expect(人工改分配方式的锁("指定分配", "自动分配")).toEqual({ assignLock: 人工锁定 });
    expect(人工改分配方式的锁(null, "指定分配")).toEqual({ assignLock: 人工锁定 });
    expect(人工改分配方式的锁("指定分配", null)).toEqual({ assignLock: 人工锁定 });
    expect(人工改分配方式的锁(null, "")).toEqual({});
    expect(人工改分配方式的锁("指定分配", " 指定分配 ")).toEqual({});
  });
  it("带锁：data 里没有分配方式不碰它", () => {
    expect(带锁("指定分配", { remark: "x" })).toEqual({ remark: "x" });
    expect(带锁("指定分配", { assignWay: "自动分配" })).toEqual({ assignWay: "自动分配", assignLock: 人工锁定 });
  });
});

describe("页面上改分配方式写锁", () => {
  it("客户详情行内改（patchCustomer）：改了值 = 锁；存回原值不锁", async () => {
    const id = await 新建id({ assignWay: "指定分配" });
    await prisma.customer.update({ where: { id }, data: { assignWay: "指定分配" } }); // 1213A-B4：新建带的培育项目会把客户这格推成项目的值，这里钉回「指定分配」只看锁
    expect(await 锁of(id)).toBeNull();
    expect((await patchCustomer(id, "assignWay", "指定分配")).ok).toBe(true);
    expect(await 锁of(id)).toBeNull();
    expect((await patchCustomer(id, "assignWay", "自动分配")).ok).toBe(true);
    expect(await 锁of(id)).toBe(人工锁定);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).assignWay).toBe("自动分配");
  });

  it("行内改：库里是旧值、原样带回 = 不动，直接返回，不写库、不留日志、不落锁", async () => {
    const id = await 新建id({ assignWay: "指定分配" });
    await prisma.customer.update({ where: { id }, data: { assignWay: "自持" } });
    const 前 = await prisma.customer.findUniqueOrThrow({ where: { id } });
    const 日志前 = await prisma.auditLog.count({ where: { entityId: id } });
    const r = await patchCustomer(id, "assignWay", "自持");
    expect(r).toEqual({ ok: true, 值: "自持" });
    const 后 = await prisma.customer.findUniqueOrThrow({ where: { id } });
    expect(后.updatedAt.getTime()).toBe(前.updatedAt.getTime());
    expect(后.assignLock).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: id } })).toBe(日志前);
  });

  it("行内清空也算人工改", async () => {
    const id = await 新建id({ assignWay: "指定分配" });
    expect((await patchCustomer(id, "assignWay", "")).ok).toBe(true);
    expect(await 锁of(id)).toBe(人工锁定);
  });

  it("客户资料表单保存（saveCustomer 编辑）：改了分配方式 = 锁；没改别的格不锁；新建时选的不锁", async () => {
    const id = await 新建id({ assignWay: "指定分配" });
    expect(await 锁of(id)).toBeNull(); // 新建选的不算「改」
    await prisma.customer.update({ where: { id }, data: { assignWay: "指定分配" } }); // 1213A-B4：培育项目可能把客户这格推成项目的值，钉回「指定分配」只看锁
    expect((await 整表保存(id, { assignWay: "指定分配" })).ok).toBe(true);
    expect(await 锁of(id)).toBeNull();
    expect((await 整表保存(id, { assignWay: "暂不分配" })).ok).toBe(true);
    expect(await 锁of(id)).toBe(人工锁定);
  });

  it("改别的格（简称）不写锁", async () => {
    const id = await 新建id();
    const 前 = await 锁of(id); // 销售建档系统记的是「个人自持」锁定类标记（1213A-small4），不是人工锁定
    expect((await patchCustomer(id, "shortName", "小名")).ok).toBe(true);
    expect(await 锁of(id)).toBe(前);
    expect(前).not.toBe(人工锁定);
  });

  it("锁上以后推导跳过这位，哪怕项目分配方式不一样", async () => {
    const id = await 新建id({ assignWay: "指定分配" });
    await patchCustomer(id, "assignWay", "暂不分配");
    const c = await prisma.customer.findUniqueOrThrow({ where: { id }, select: { id: true, assignWay: true, assignLock: true } });
    expect(推导客户分配(c, [{ id: "p", customerId: id, assignMode: "自动分配", createdAt: 0 }])).toEqual({ 动作: "锁定", 原因: "人工锁定" });
  });
});
