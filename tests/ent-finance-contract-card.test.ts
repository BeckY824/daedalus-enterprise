/** 改合同的卡片、动作、传件接口、导入不写（T-1056）。数据都是编的 */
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

describe("合同变更卡", () => {
  it("负责人、财务看得到，旁人没有；差多少、谁能点由服务端给", async () => {
    expect(await 读卡(销售)).toMatchObject({ 可发起: true, 变更们: [] });
    expect((await 发(销售)).ok).toBe(true);
    const 销卡 = (await 读卡(销售))!.变更们[0];
    expect(销卡).toMatchObject({ status: "待审", 能审: false, 能撤: true, 能传: false });
    expect(销卡.差).toContain("增加");
    expect((await 读卡(财务))!.变更们[0]).toMatchObject({ 能审: true });
    expect(await 读卡(旁人)).toBeUndefined();
  });
  it("丢单：在走的财务只能不同意、别人先不处理；多合同没开：写明要先打开", async () => {
    await 发(销售);
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    expect((await 读卡(财务))!.变更们[0]).toMatchObject({ 停: "项目已丢单，只能不同意", 能审: true });
    expect((await 读卡(销售))!.变更们[0]).toMatchObject({ 停: "项目已丢单，先不处理", 能审: false });
    await 开(true, false);
    expect(await 读卡(销售)).toMatchObject({ 缺多合同: true, 可发起: false });
  });
  it("关着：没有这张卡", async () => {
    await 开(false);
    expect(await 读卡(销售)).toBeUndefined();
  });
});

describe("带编号直接调", () => {
  it("旁人审不了、传不了；负责人传签好件生效，签件记着谁传的", async () => {
    const r = await 发(销售) as { id: string };
    expect((await 以(旁人, () => 审变更Action(项目id, r.id, { 同意: true, 看到的: "待审" }))).ok).toBe(false);
    expect((await 以(财务, () => 审变更Action(项目id, r.id, { 同意: true, 看到的: "待审" }))).ok).toBe(true);
    expect(await 传(旁人, r.id)).toMatchObject({ ok: false });
    expect(await 传(销售, r.id)).toMatchObject({ ok: true, status: "已生效" });
    expect((await 读卡(销售))!.变更们[0].签件们).toMatchObject([{ name: "s.pdf", 版: 1, 谁: 销售.name }]);
  });
});

describe("导入不改签完合同的金额", () => {
  const 跳 = (值: Record<string, unknown>) => 合同格要跳过(prisma, 项目id, 值, {});
  it("开着：老单只有项目那格也不写，说明要走发起变更；金额没变、没签完照写", async () => {
    await prisma.entProjectContract.deleteMany({});
    expect(await 跳({ contractAmount: 120 })).toBe(true);
    expect(await 合同格没写话(prisma, 项目id)).toBe(要走改合同话);
    expect(await 跳({ contractAmount: 100 })).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "签订合同" } });
    expect(await 跳({ contractAmount: 120 })).toBe(false);
  });
  it("关着照旧：没有合同行就照写", async () => {
    await prisma.entProjectContract.deleteMany({});
    await 开(false);
    expect(await 跳({ contractAmount: 120 })).toBe(false);
  });
});
