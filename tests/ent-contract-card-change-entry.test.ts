/** T-1260：合同卡签约后换成「发起变更」的取数。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读财务挂载, type 卡上下文 } from "@/packs/finance/ui/projects/id/finance/load";
import { 合同卡数据of } from "@/lib/project/contract-card-db";
import { 改合同Action } from "@/app/(app)/projects/[id]/contract-actions";
import { 发起变更Action, 审变更Action } from "@/packs/finance/ui/projects/id/finance/contract-change-actions";
import { POST } from "@/app/api/finance/contract-change/route";
import { 合同格要跳过, 合同格没写话 } from "@/lib/enterprise-import/contract-cell-skip";
import { 要走改合同话 } from "@/packs/finance/lib/board/change-guard";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 旁人: 人, 项目id = "", 客户id = "", 合同id = "";
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean, 多合同 = true) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, 多合同); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 读卡 = (u: 人) => 以(u, async () => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
  const r = await 读财务挂载({ me: u as unknown as 卡上下文["me"], 规则: (await import("@/lib/project/org-rules")).默认组织规则, org: await 权限组织(), p: { ...p, customerId: 客户id } });
  return r.财务板块?.卡.合同变更;
});
const 发 = (u: 人, amount = 120) => 以(u, () => 发起变更Action(项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户加量" }));
const 传 = (u: 人, id: string) => 以(u, async () => (await POST(new Request(`http://x/api/finance/contract-change?id=${id}&name=s.pdf&amount=120&currency=CNY`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array([1, 2, 3]) }))).json());

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "sales"); 财务 = await 造人("fin", "admin"); 旁人 = await 造人("s2", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 卡 = async (u: 人) => 以(u, async () => 合同卡数据of(u as never, await 权限组织(), { ...(await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })), 已加入: [] }));
const 改项目 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });

describe("合同卡签约后的入口（T-1260）", () => {
  it("没签完、变更开关关着：没有这项，三个钮照旧", async () => {
    await 改项目({ phase: "商机", node: "签订合同" });
    expect((await 卡(销售))!.变更).toBeUndefined();
    await 改项目({ phase: "订单", node: "生产备货" });
    await 开(false);
    expect((await 卡(销售))!.变更).toBeUndefined();
  });
  it("签约后：负责人能点；丢单、结算已确认置灰说原因", async () => {
    expect((await 卡(销售))!.变更).toEqual({ 可发起: true });
    await 改项目({ settleStatus: "已确认" });
    expect((await 卡(销售))!.变更!.灰).toContain("撤销结算确认");
    await 改项目({ settleStatus: null, result: "丢单" });
    expect((await 卡(销售))!.变更!.灰).toContain("丢单");
  });
  it("有一笔在走：写明在等谁", async () => {
    await 发(销售);
    expect((await 卡(销售))!.变更!.等).toContain("等财务审");
  });
  it("变更在等审：只改合同号照旧存得进，改金额照旧拒", async () => {
    await 发(销售);
    const 原 = { contractNo: null, kind: "主合同", amount: 100, currency: "CNY", status: "生效" };
    const 改 = (x: object) => 以(销售, () => 改合同Action(合同id, { contractNo: "编造号-2", kind: "主合同", amount: 100, currency: "CNY", ...x }, 原));
    expect(await 改({ amount: 130 })).toMatchObject({ ok: false, error: 要走改合同话 });
    expect(await 改({})).toMatchObject({ ok: true });
    expect((await prisma.entProjectContract.findUniqueOrThrow({ where: { id: 合同id } })).contractNo).toBe("编造号-2");
  });
  it("补录 0 金额照旧；从没录过金额的照旧直接录", async () => {
    await prisma.entProjectContract.deleteMany({ where: { projectId: 项目id } });
    await 改项目({ contractAmount: 0 });
    expect((await 卡(销售))!.变更).toBeUndefined();
    await 改项目({ contractAmount: null });
    expect((await 卡(销售))!.变更).toBeUndefined();
    await 改项目({ contractAmount: 100 });
    expect((await 卡(销售))!.变更).toEqual({ 可发起: true });
  });
});
