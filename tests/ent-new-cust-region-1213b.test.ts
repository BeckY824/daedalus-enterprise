/**
 * 1213A fix70b R1：只建客户 + 业务线「暂不分配」+ 自动分配 + 填了地区：方向按客户地区定（弹窗文字「默认按客户区域」），
 * 不被自动建的潜客培育项目上「按负责人推的线」盖过；客户明确标了内贸 / 外贸的照旧跟标签。
 * 同一份逻辑还管转让框 / 公海分配 / 批量分配取默认方向（客户默认分配方向）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 撤销自动分配, 自动分配线索 } from "@/app/(app)/leads/assign-actions";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 建档只建客户 } from "@/app/(app)/projects/actions";
import { 客户默认分配方向 } from "@/lib/enterprise/assign-direction-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 北京日期 } from "./helpers/beijing-date";

afterAll(() => prisma.$disconnect());

let 老板: string, 内市场: string, 外市场: string, 无线市场: string, 渠运: string, 乙: string, 丙: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 号 = 0;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  老板 = await 人("boss", "director");
  内市场 = await 人("mktin", "marketing_mgr", "内贸");
  外市场 = await 人("mktout", "marketing_mgr", "外贸");
  无线市场 = await 人("mktnone", "marketing_mgr");
  渠运 = await 人("ops", "channel_ops", "内贸");
  乙 = await 人("yi", "sales", "内贸");
  丙 = await 人("bing", "sales", "外贸");
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

/** 新建客户弹窗只建客户：业务线、地区可调，分配方式默认自动分配；电话一律大陆手机，证明定线靠的是地区 */
function 只建(负责人: string, 企业资料: Record<string, unknown>, 分配方式 = 1) {
  号++;
  return {
    客户: {
      name: `区域客户${号}`, phone: `1390001${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料,
      项目分配: { 分配方式 },
    },
    联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: `${北京日期(-1)} 10:00` },
  } as never;
}
const 培育of = (customerId: string) => prisma.project.findFirstOrThrow({ where: { customerId }, include: { customer: true } });
const 建 = async (人: string, 资料: Record<string, unknown>) => {
  当(人);
  const r = await 建档只建客户(只建(人, 资料));
  expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
  if (!r.ok) throw new Error("建不成");
  return 培育of(r.customerId);
};

describe("R1 暂不分配 + 自动分配：按客户地区，不按创建人的线", () => {
  it("内贸线市场管理、地区国外：分给外贸丙，项目线 = 外贸", async () => {
    const p = await 建(内市场, { bizLine: "暂不分配", addrCountry: "德国" });
    expect([p.ownerId, p.customer.salesOwnerId, p.bizLine]).toEqual([丙, 丙, "外贸"]);
  });
  it("外贸线市场管理、地区中国大陆：分给内贸乙，项目线 = 内贸", async () => {
    const p = await 建(外市场, { bizLine: "暂不分配", addrCountry: "中国", addrProvince: "广东省" });
    expect([p.ownerId, p.customer.salesOwnerId, p.bizLine]).toEqual([乙, 乙, "内贸"]);
  });
  it("没设线的市场管理、地区国外：按地区分外贸丙（不被默认内贸盖过）", async () => {
    const p = await 建(无线市场, { bizLine: "暂不分配", addrCountry: "德国" });
    expect([p.ownerId, p.bizLine]).toEqual([丙, "外贸"]);
  });
  it("内贸线渠道运营、地区国外：分给外贸丙", async () => {
    const p = await 建(渠运, { bizLine: "暂不分配", addrCountry: "德国" });
    expect([p.ownerId, p.bizLine]).toEqual([丙, "外贸"]);
  });
  it("本线地区照旧自动分：内贸线市场管理、地区大陆 → 乙", async () => {
    const p = await 建(内市场, { bizLine: "暂不分配", addrCountry: "中国", addrProvince: "广东省" });
    expect([p.ownerId, p.bizLine]).toEqual([乙, "内贸"]);
  });
  it("客户明确标了外贸：照旧跟标签（地区写大陆也分外贸）", async () => {
    const p = await 建(外市场, { bizLine: "外贸", addrCountry: "中国", addrProvince: "广东省" });
    expect([p.ownerId, p.bizLine]).toEqual([丙, "外贸"]);
  });
});

describe("R1 另核：转让框 / 公海分配 / 批量分配取默认方向（客户默认分配方向）", () => {
  it("客户没标线、培育项目线只是按负责人推的（内贸）、地区国外：默认方向 = 外贸（按区域）", async () => {
    // 分配方式选暂不分配，留在内贸市场名下，培育项目线 = 负责人的线 内贸
    当(内市场);
    const r = await 建档只建客户(只建(内市场, { bizLine: "暂不分配", addrCountry: "德国" }, 3));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const q = await 培育of(r.customerId);
    expect(q.bizLine).toBe("内贸");
    expect(await 客户默认分配方向(await 读组织(), r.customerId, 内市场, q.id)).toMatchObject({ 线: "外贸", 来源: "区域" });
  });
  it("客户标了外贸：默认方向跟标签（对照，外贸线市场管理建）", async () => {
    当(外市场);
    const r = await 建档只建客户(只建(外市场, { bizLine: "外贸", addrCountry: "中国" }, 3));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const q = await 培育of(r.customerId);
    expect(await 客户默认分配方向(await 读组织(), r.customerId, 外市场, q.id)).toMatchObject({ 线: "外贸", 来源: "业务线" });
  });
  it("没标线、培育项目线是推的（内贸）、之后自动分给了外贸丙：项目线跟着改外贸；撤销还成内贸", async () => {
    当(内市场);
    const r = await 建档只建客户(只建(内市场, { bizLine: "暂不分配", addrCountry: "德国" }, 3));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const q = await 培育of(r.customerId);
    const 分 = await 自动分配线索(q.id, { 项目: true });
    expect(分.ok, 分.ok ? "" : (分 as { error: string }).error).toBe(true);
    const 后 = await 培育of(r.customerId);
    expect([后.ownerId, 后.bizLine]).toEqual([丙, "外贸"]);
    expect([后.assignMode, 后.customer.assignWay]).toEqual(["自动分配", "自动分配"]); // 1213A-B4：客户这格跟着项目
    if (!分.ok) return;
    const 撤 = await 撤销自动分配(q.id, (分 as { 还原?: unknown }).还原);
    expect(撤.ok, 撤.ok ? "" : 撤.error).toBe(true);
    const 回 = await 培育of(r.customerId);
    expect([回.ownerId, 回.bizLine, 回.assignMode, 回.customer.assignWay]).toEqual([内市场, "内贸", "暂不分配", "暂不分配"]);
  });
});

describe("1213A 小改3 件5：培育项目是「个人自持」（建给非市场成员）时，线也认出是系统推的", () => {
  it("没标线、培育项目线是推的（内贸）+ 分配方式个人自持、地区国外：默认方向 = 外贸（按区域），不偏内贸", async () => {
    当(内市场);
    const r = await 建档只建客户(只建(内市场, { bizLine: "暂不分配", addrCountry: "德国" }, 3));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const q = await 培育of(r.customerId);
    await prisma.project.update({ where: { id: q.id }, data: { assignMode: "个人自持" } });
    expect(q.bizLine).toBe("内贸");
    expect(await 客户默认分配方向(await 读组织(), r.customerId, 内市场, q.id)).toMatchObject({ 线: "外贸", 来源: "区域" });
  });
  it("对照：个人自持、但项目线不是负责人的线（人手选的外贸）= 不是推的，默认方向跟项目标签", async () => {
    当(内市场);
    const r = await 建档只建客户(只建(内市场, { bizLine: "暂不分配", addrCountry: "中国", addrProvince: "广东省" }, 3));
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    if (!r.ok) return;
    const q = await 培育of(r.customerId);
    await prisma.project.update({ where: { id: q.id }, data: { assignMode: "个人自持", bizLine: "外贸" } });
    expect(await 客户默认分配方向(await 读组织(), r.customerId, 内市场, q.id)).toMatchObject({ 线: "外贸", 来源: "业务线" });
  });
});
