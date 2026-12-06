/**
 * P-转-59：条线总管理撤回本线同事发起的客户转让（E-881 二）。
 * 本线可撤 / 别线拒 / 非条线总管理拒 / 理由空拒 / 接手方已有效沟通拒（无效沟通、任务提醒不算）/ 成立后次数和钟还原且 7 天护栏照 M-公海-48 / 通知两人 / 日志。
 * 时钟：固定注入（只伪造 Date），日期远期，期望值跟着输入算。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 条线撤回转让 } from "@/app/(app)/customers/actions";
import { 接手方在跟进话 } from "@/lib/enterprise/line-withdraw";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 等通知推完 } from "@/lib/enterprise/notify";

type 人 = { id: string; role: string };
const 起 = new Date("2099-03-02T04:00:00Z");
const 加分 = (分: number) => new Date(起.getTime() + 分 * 60_000);
const 加天 = (天: number) => new Date(起.getTime() + 天 * 86_400_000);
let 总内: 人, 总外: 人, 管内: 人, 甲: 人, 乙: 人, 外销: 人, 号 = 0;

async function 建(email: string, role: string, bizRole: string, line: string | null): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
/** 客户现归乙，最近一条换负责人是 甲 → 乙（发起人 = 甲，kind assign）；转让时刻 = 起 */
async function 转过(发起: 人 = 甲, 从: 人 = 甲, 到: 人 = 乙) {
  const c = await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1380001${String(号).padStart(4, "0")}`, salesOwnerId: 到.id } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 发起.id, fromOwnerId: 从.id, toOwnerId: 到.id, kind: "assign", at: 起 } });
  return c;
}
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 记沟通 = (customerId: string, ownerId: string, 改: Partial<{ type: string; title: string; content: string; createdAt: Date }> = {}) =>
  prisma.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "电话", content: "客户确认下周三到店看样品并带技术负责人", createdAt: 加分(10), ...改 } });

beforeEach(async () => {
  await resetDb();
  号 = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(加分(60));
  总内 = await 建("dir-in", "ADMIN", "director", "内贸");
  总外 = await 建("dir-out", "ADMIN", "director", "外贸");
  管内 = await 建("mgr-in", "MANAGER", "sales_mgr", "内贸");
  甲 = await 建("a", "SALES", "sales", "内贸");
  乙 = await 建("b", "SALES", "sales", "内贸");
  外销 = await 建("out", "SALES", "sales", "外贸");
  当(总内);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("条线总管理撤回转让：谁能撤", () => {
  it("本线可撤：负责人还给原负责人，被撤那条换负责人记录删掉", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "转错人了")).toEqual({ ok: true });
    expect(await 归谁(c.id)).toBe(甲.id);
    expect(await prisma.customerOwnerLog.count({ where: { customerId: c.id, kind: "assign" } })).toBe(0);
  });
  it("别线条线总管理拒：不动", async () => {
    const c = await 转过();
    当(总外);
    expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false, error: expect.stringContaining("本线") });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("非条线总管理拒（销售管理、发起人自己走这个入口、销售）", async () => {
    const c = await 转过();
    for (const p of [管内, 甲, 乙]) {
      当(p);
      expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false, error: expect.stringContaining("只有条线总管理") });
    }
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("发起人是别线的同事：本线总管理也不能撤", async () => {
    const c = await 转过(外销, 外销, 乙);
    expect(await 条线撤回转让(c.id, "试试")).toMatchObject({ ok: false });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("理由空 / 全空白拒", async () => {
    const c = await 转过();
    for (const 理由 of ["", "   ", "\n\t"]) expect(await 条线撤回转让(c.id, 理由)).toEqual({ ok: false, error: "撤回要写理由" });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("负责人之后又变过拒", async () => {
    const c = await 转过();
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 甲.id } });
    expect(await 条线撤回转让(c.id, "x")).toMatchObject({ ok: false, error: expect.stringContaining("又变过") });
    // 最近一条不是转让（如出公海领取）也拒
    const d = await 转过();
    await prisma.customerOwnerLog.create({ data: { customerId: d.id, userId: 乙.id, fromOwnerId: 乙.id, toOwnerId: 乙.id, kind: "claim", at: 加分(5) } });
    expect(await 条线撤回转让(d.id, "x")).toMatchObject({ ok: false });
  });
});

describe("接手方已记有效沟通不许撤", () => {
  it("接手方转让后记了有效沟通：拒，提示可反向再转", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: false, error: 接手方在跟进话 });
    expect(await 归谁(c.id)).toBe(乙.id);
  });
  it("无效沟通（太短、占位词）不算：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { content: "跟进" });
    await 记沟通(c.id, 乙.id, { content: "1" });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("任务、提醒不算沟通：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { type: "TASK" });
    await 记沟通(c.id, 乙.id, { type: "REMIND" });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("转让之前记的、别人记的有效沟通不算：能撤", async () => {
    const c = await 转过();
    await 记沟通(c.id, 乙.id, { createdAt: new Date(起.getTime() - 60_000) });
    await 记沟通(c.id, 甲.id);
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
  it("接手方的有效沟通被删了（软删）：不算，能撤", async () => {
    const c = await 转过();
    const f = await 记沟通(c.id, 乙.id);
    await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: 加分(20) } });
    expect(await 条线撤回转让(c.id, "x")).toEqual({ ok: true });
  });
});

describe("留痕、通知、三态还原", () => {
  it("操作日志带理由和操作人身份；通知发起人和接手方（带理由），不通知操作人自己", async () => {
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "客户其实归外贸")).toEqual({ ok: true });
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Customer", entityId: c.id }, orderBy: { at: "desc" } });
    expect(日志.summary).toContain("客户其实归外贸");
    expect(JSON.parse(日志.detail ?? "{}")).toMatchObject({ 条线总管理撤回: true, 操作人身份: "条线总管理", 理由: "客户其实归外贸", 发起人: 甲.id, 接手方: 乙.id });
    await 等通知推完();
    for (const u of [甲, 乙]) {
      const n = await prisma.entNotice.findMany({ where: { userId: u.id } });
      expect(n).toHaveLength(1);
      expect(n[0].body).toContain("客户其实归外贸");
    }
    expect(await prisma.entNotice.count({ where: { userId: 总内.id } })).toBe(0);
  });
  it("三态开着：撤回记一行撤销转让（钟还原）；同一对 7 天内「转—撤—转」第二次撤回记「计次」，隔过 7 天又照还原", async () => {
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    const vias = async (id: string) => (await prisma.entCustomerStateLog.findMany({ where: { customerId: id, via: { startsWith: "撤销转让" } }, orderBy: { at: "asc" } })).map((x) => x.via);
    const 再转 = async (id: string, 天: number) => {
      await prisma.customer.update({ where: { id }, data: { salesOwnerId: 乙.id } });
      await prisma.customerOwnerLog.create({ data: { customerId: id, userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 乙.id, kind: "assign", at: 加天(天) } });
    };
    const c = await 转过();
    expect(await 条线撤回转让(c.id, "第一次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让"]);
    await 再转(c.id, 1);
    vi.setSystemTime(加天(3));
    expect(await 条线撤回转让(c.id, "第二次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让", "撤销转让·计次"]);
    // 距上一次撤销已过 7 天（按 7×24 小时滚动算）：又照还原
    await 再转(c.id, 11);
    vi.setSystemTime(加天(12));
    expect(await 条线撤回转让(c.id, "第三次")).toEqual({ ok: true });
    expect(await vias(c.id)).toEqual(["撤销转让", "撤销转让·计次", "撤销转让"]);
  });
});
