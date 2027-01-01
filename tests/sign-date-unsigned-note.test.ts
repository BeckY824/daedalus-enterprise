/**
 * 210：「其中 N 单还没填签约日期」——N 与点开的名单条数相同（同一个条件、同一圈人）；只含在订单、没填、没进订单记录的；按可见范围。
 * 固定年份、不依赖今天。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 数未填签约日期 } from "@/lib/project/home-cards-db"; import { 首页卡的人 } from "@/lib/biz-core/home-card-people";
import { 首页卡条件 } from "@/lib/project-core/home-cards";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/nodes";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 管: 人, 甲: 人, 乙: 人, 客户: string;
const 建 = async (name: string, owner: 人, o: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name, customerId: 客户, ownerId: owner.id, creatorId: owner.id, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", ...o } as never })).id;
/** 名单条数：和项目页 ?f=no-sign-date 一样，用同一个卡条件在同一圈人里数（带范围的 prisma） */
const 名单数 = async (u: 人) => 以(u, async () => {
  const 谁 = await 首页卡的人(u);
  return (await prisma.project.findMany({ where: { AND: [首页卡条件("no-sign-date", await 生效组织规则(), 字典of(true), new Date(`${2001}-06-15T00:00:00Z`)), ...(谁 ? [{ ownerId: { in: [...谁] } }] : [])] }, select: { id: true } })).length;
});

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 甲 = await 造人("s1", "测试销售甲", "SALES", "sales"); 乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000004", salesOwnerId: 甲.id } })).id;
  await 建("甲老订单一", 甲); await 建("甲老订单二", 甲); await 建("乙老订单", 乙);
  await 建("老订单已填", 甲, { signDate: new Date(`${2001}-05-02T00:00:00+08:00`) });
  const 有留痕 = await 建("有留痕没填", 甲);
  await prisma.projectNodeLog.create({ data: { projectId: 有留痕, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: new Date(`${2001}-05-10T00:00:00+08:00`) } });
  await 建("老订单异常", 甲, { result: "异常状态" });
  await 建("商机一单", 甲, { phase: "商机", node: "首款到账" });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("还没填签约日期：N 与名单条数相同", () => {
  it("销售各自只看自己；总管理看全部；N = 名单条数；已填、有留痕、不在订单的不在内；异常状态的老订单和补日期后的口径一致，在内", async () => {
    for (const [u, 期望] of [[甲, 3], [乙, 1], [管, 4]] as const) {
      const n = await 以(u, () => 数未填签约日期(u));
      expect([u.name, n]).toEqual([u.name, 期望]);
      expect(await 名单数(u)).toBe(n);
    }
  });
  it("填了一单以后 N 和名单一起少一；全填完 N = 0（页面上不显示）", async () => {
    const id = (await prisma.project.findFirstOrThrow({ where: { name: "乙老订单" } })).id;
    await prisma.project.update({ where: { id }, data: { signDate: new Date(`${2001}-06-02T00:00:00+08:00`) } });
    expect(await 以(乙, () => 数未填签约日期(乙))).toBe(0);
    expect(await 名单数(乙)).toBe(0);
    expect(await 以(管, () => 数未填签约日期(管))).toBe(3);
  });
});

describe("项目页「本月赢单」筛选头：同一句「其中 N 单还没填签约日期」", () => {
  const 顶条们 = async (u: 人, f?: string) => {
    const { 项目页 } = await import("@/app/(app)/projects/board-page");
    const el = (await 以(u, () => 项目页(u as never, { ...(f ? { f } : {}) } as never))) as { props: { 顶条?: { props?: { n?: number } } | null } };
    return ([(el.props.顶条?.props as { children?: unknown } | undefined)?.children].flat()[0] as { props?: { n?: number } } | undefined) ?? null;
  };
  it("f=month-won：顶条是同一个取数函数的 N（甲 3、乙 1、总管理 4）；别的筛选、没筛选不带", async () => {
    for (const [u, 期望] of [[甲, 3], [乙, 1], [管, 4]] as const) {
      const 条 = await 顶条们(u, "month-won");
      expect([u.name, 条?.props?.n]).toEqual([u.name, 期望]);
      expect(期望).toBe(await 以(u, () => 数未填签约日期(u)));
    }
    expect(await 顶条们(甲, "no-follow")).toBeNull();
    expect(await 顶条们(甲)).toBeNull();
  });
  it("N = 0 时组件不画", async () => {
    const { default: 注 } = await import("@/components/UnsignedDateNote");
    expect(注({ n: 0 })).toBeNull();
    expect(注({ n: 2 })).not.toBeNull();
  });
});

describe("232-5：两句话与按页面选的人 / 批次", () => {
  it("数没填签约两类：暂按 = 有进订单记录没填（本段）、没算 = 老订单没填；跟着选的人和批次；各角色", async () => {
    const { 数没填签约两类 } = await import("@/lib/project/home-cards-db");
    const 段 = { gte: new Date(`${2001}-05-01T00:00:00+08:00`), lte: new Date(`${2001}-05-31T23:59:59+08:00`) };
    const 看 = (u: 人, o: Parameters<typeof 数没填签约两类>[1] = {}) => 以(u, () => 数没填签约两类(u, { 段, ...o }));
    expect(await 看(甲)).toEqual({ 暂按: 1, 没算: 3 });
    expect(await 看(乙)).toEqual({ 暂按: 0, 没算: 1 });
    expect(await 看(管)).toEqual({ 暂按: 1, 没算: 4 });
    expect(await 看(管, { 人: 乙.id })).toEqual({ 暂按: 0, 没算: 1 }); // 总管理选了乙：只数乙
    await prisma.project.updateMany({ where: { name: "乙老订单" }, data: { importBatch: "批甲" } });
    expect(await 看(管, { 批: { 批: "批甲", 排: false } })).toEqual({ 暂按: 0, 没算: 1 });
    expect(await 看(管, { 批: { 批: "批甲", 排: true } })).toEqual({ 暂按: 1, 没算: 3 });
    expect(await 看(管, { 段: { gte: new Date(`${2001}-06-01T00:00:00+08:00`), lte: new Date(`${2001}-06-30T00:00:00+08:00`) } })).toMatchObject({ 暂按: 0 });
  });
  it("组件：两句分开；都为 0 不画；只有一类时只画那一句", async () => {
    const { default: 注 } = await import("@/components/UnsignedDateNote");
    expect(注({ n: 0, 暂按: 0 })).toBeNull();
    expect(JSON.stringify(注({ n: 0, 暂按: 2 }))).toContain("单还没填签约日期，暂按点进订单那天算");
    const 两 = JSON.stringify(注({ n: 3, 暂按: 2 }), (k, v) => (k === "type" && typeof v !== "string" ? "组件" : v));
    expect(两).toContain("暂按点进订单那天算");
    expect(两).toContain("没算进业绩");
    expect(两).not.toContain("其中");
  });
  it("详情页读签约日期：有进订单记录标 true，老订单 false", async () => {
    const { 读签约日期Action } = await import("@/app/(app)/projects/sign-date-actions");
    const 有 = (await prisma.project.findFirstOrThrow({ where: { name: "有留痕没填" } })).id;
    const 无 = (await prisma.project.findFirstOrThrow({ where: { name: "甲老订单一" } })).id;
    expect(await 以(甲, () => 读签约日期Action(有))).toMatchObject({ ok: true, 日期: null, 有进订单记录: true });
    expect(await 以(甲, () => 读签约日期Action(无))).toMatchObject({ ok: true, 日期: null, 有进订单记录: false });
  });
});
