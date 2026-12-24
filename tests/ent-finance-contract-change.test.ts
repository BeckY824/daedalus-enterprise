/** 改合同主链（T-1056）：发起、审、撤回、签好件生效 / 待重审、关着拦。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 撤回变更, 审变更, 传签好件, 先撤结算话, 丢单话, 没开话, 已有在走话, 不能审自己话, 不能审话, 被抢话, 没签完话 } from "@/lib/project/finance-board/contract-change-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 旁人: 人, 项目id = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
const 发起 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", amount, currency: "CNY", reason: "客户加量" }));
const 现额 = async () => (await prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } })).map((c) => c.amount);
const 成 = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r as T & { ok: true; id: string; status: string }; };
let 合同id = "";
const 改 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户加量" }));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin"); 旁人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("改合同", () => {
  it("关着：发起不了，什么都不写", async () => {
    await 开(false);
    expect(await 改(销售, 120)).toEqual({ ok: false, error: 没开话 });
    expect(await prisma.entContractChange.count()).toBe(0);
  });
  it("负责人发起 → 财务同意 → 传签好件生效；等审时金额照旧；同一份只能一份在走", async () => {
    const r = 成(await 改(销售, 120));
    expect(await 现额()).toEqual([100]);
    expect(await 改(销售, 130)).toEqual({ ok: false, error: 已有在走话 });
    expect(await 以(销售, () => 审变更(销售, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 不能审话 });
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    expect(await 现额()).toEqual([100]);
    expect(成(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).status).toBe("已生效");
    expect(await 现额()).toEqual([120]);
    expect(await prisma.attachment.count({ where: { contractChangeId: r.id, userId: 销售.id } })).toBe(1);
  });
  it("签回金额和审过的不同：转待重审，再同意、再传才生效", async () => {
    const r = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    expect(成(await 以(销售, () => 传签好件(销售, r.id, { amount: 110, currency: "CNY", 文件: 件 }))).status).toBe("待重审");
    expect(await 现额()).toEqual([100]);
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待重审" })));
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 110, currency: "CNY", 文件: 件 })));
    expect(await 现额()).toEqual([110]);
  });
  it("财务发起的自己不能审；旁人发起不了；没签完合同的单不用发起", async () => {
    const r = 成(await 改(财务, 90));
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 不能审自己话 });
    expect((await 发起(旁人, 80)).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "签订合同" } });
    expect(await 发起(销售, 80)).toEqual({ ok: false, error: 没签完话 });
  });
  it("撤回和同意撞上只能成一个", async () => {
    const r = 成(await 改(销售, 120));
    const 两 = [await 以(销售, () => 撤回变更(销售, r.id, "待审")), await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))];
    expect(两.filter((x) => x.ok)).toHaveLength(1);
    expect(两[1]).toEqual({ ok: false, error: 被抢话 });
    expect((await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("已撤回");
  });
  it("老单只在项目上填了金额：第一次发起先补成主合同", async () => {
    await prisma.entProjectContract.deleteMany({ where: { projectId: 项目id } });
    成(await 发起(销售, 150));
    expect(await 现额()).toEqual([100]);
  });
  it("系统管理员代审财务发起的；补充协议生效多一行；生效时清掉点收齐", async () => {
    const 管 = await 造人("adm", "SALES", "director"); 忘掉企业版范围();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, actualSettledById: 财务.id, actualSettledAt: new Date(0), actualSettledNote: "收齐" } });
    const r = 成(await 以(财务, () => 发起变更(财务, 项目id, { kind: "补充协议", amount: 30, currency: "CNY", reason: "加配件" })));
    成(await 以(管, () => 审变更(管, r.id, { 同意: true, 看到的: "待审" })));
    expect((await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).actualSettledAt).not.toBeNull();
    成(await 以(销售, () => 传签好件(销售, r.id, { amount: 30, currency: "CNY", 文件: 件 })));
    expect((await 现额()).sort()).toEqual([100, 30].sort());
    expect(await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).toMatchObject({ actualSettledById: null, actualSettledAt: null, actualSettledNote: null });
  });
  it("作废生效：合同行作废，已收的提示退款", async () => {
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 40, confirmedAt: new Date(0), confirmedById: 财务.id } });
    const r = 成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId: 合同id, reason: "客户取消" })));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    const 出 = 成(await 以(销售, () => 传签好件(销售, r.id, { 文件: 件 })));
    expect(出.status).toBe("已生效");
    expect(await 现额()).toEqual([]);
    expect((出 as { 提示?: string[] }).提示?.join()).toContain("退款");
  });
  it("改少了：提示退款、作废重开、提成差额；提成不动", async () => {
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(0), currency: "CNY", amount: 80, confirmedAt: new Date(0), confirmedById: 财务.id } });
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 90, currency: "CNY" } });
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: new Date(0), fixedTotal: 5 } });
    const r = 成(await 改(销售, 60)) as { id: string; 提示?: string[] };
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    const 出 = 成(await 以(销售, () => 传签好件(销售, r.id, { amount: 60, currency: "CNY", 文件: 件 }))) as { 提示?: string[] };
    for (const 话 of [r.提示, 出.提示]) {
      expect(话).toHaveLength(3);
      expect(话![0]).toContain("20"); expect(话![0]).toContain("退款");
      expect(话![1]).toContain("30"); expect(话![1]).toContain("作废重开");
      expect(话![2]).toContain("40"); expect(话![2]).toContain("提成");
    }
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedTotal).toBe(5);
  });
  it("丢单以后审不了、传不了签好件；进回收站的不能审", async () => {
    const r = 成(await 改(销售, 120));
    const 设 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });
    await 设({ result: "丢单" });
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 丢单话 });
    await 设({ result: null });
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    await 设({ result: "丢单" });
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).toEqual({ ok: false, error: 丢单话 });
    await 设({ result: null, deletedAt: new Date(0) });
    expect((await 以(财务, () => 审变更(财务, r.id, { 同意: false, 原因: "不做了", 看到的: "已同意" }))).ok).toBe(false);
    expect((await prisma.entContractChange.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("已同意");
  });
  it("结算已确认：发起、传签好件都要先撤结算", async () => {
    const r = 成(await 改(销售, 120));
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 120, currency: "CNY", 文件: 件 }))).toEqual({ ok: false, error: 先撤结算话 });
    await prisma.entContractChange.deleteMany({});
    expect(await 改(销售, 130)).toEqual({ ok: false, error: 先撤结算话 });
  });
});
