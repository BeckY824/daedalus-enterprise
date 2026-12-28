/**
 * 金额第二刀 H 单：项目详情「合同」卡 + 项目合同金额那一格只读 + 导入跳过 + 首页 AI 说明。
 *   一、纯函数：排序（作废最后）、补充协议 +/−、合计按币种分行
 *   二、取数 合同卡数据of：关着不查；角色（负责人 / 非负责人 / 财务 / 系统管理员 / 市场管理）；没合同行时只有能写的人看到；结算已确认旗
 *   三、并发：两人同时改，后存的收到「刚有人改过」；作废带原因写进留痕
 *   四、项目合同金额那一格：开着有合同行 = 改项目拦；没合同行、关着照旧
 *   五、导入：开着有合同行跳过这两格并说明；关着、没合同行不跳
 *   六、首页 AI：开着按合同金额分组明说「按项目上登记的」；筛选 / 排序按合计、不加；关着、别的字段不加
 * 测试数据都是编的；不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 建合同, 作废合同 } from "@/lib/project/contracts-db";
import { 建合同Action } from "@/app/(app)/projects/[id]/contract-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 市管: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 多合同: boolean) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("multi-contract", 多合同); };
const 项目行 = async () => (await prisma.project.findUnique({ where: { id: 项目id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } }))!;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  市管 = await 造人("mk", "测试市管", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

type 参 = { contractNo?: string; kind?: string; amount: number; currency?: string };
const 录 = (u: 人, x: 参, 照记?: string[]) => 以(u, () => 建合同(u, 项目id, { currency: "CNY", ...x }, 照记));
const 份数 = () => prisma.entProjectContract.count({ where: { projectId: 项目id } });
const 被问 = { ok: false, 同款: { ids: [expect.any(String)] } };

describe("合同重复录先问一句（T-1392）", () => {
  beforeEach(async () => { await 开(true, true); });
  it("连录两份一样的主合同：第二份先问、没写进去；照录能存；之后又多一份要再问", async () => {
    expect(await 录(销售, { contractNo: "A1", amount: 10000 })).toMatchObject({ ok: true });
    const r = await 录(财务, { contractNo: "A1", amount: 10000 });
    expect(r).toMatchObject(被问);
    expect(r.ok === false && r.error).toContain("测试销售甲");
    expect(r.ok === false && r.error).toContain("10,000");
    expect(await 份数()).toBe(1);
    const ids = r.ok ? [] : r.同款!.ids;
    expect(await 录(财务, { contractNo: "A1", amount: 10000 }, ids)).toMatchObject({ ok: true });
    expect(await 份数()).toBe(2);
    // 连点两下「照录」：带的还是旧的那几个 id，再问
    expect(await 录(财务, { contractNo: "A1", amount: 10000 }, ids)).toMatchObject({ ok: false, 同款: { ids: [ids[0], expect.any(String)] } });
    expect(await 份数()).toBe(2);
  });
  it("同合同号、金额不同：先问", async () => {
    await 录(销售, { contractNo: "A1", amount: 10000 });
    expect(await 录(销售, { contractNo: "A1", amount: 12000 })).toMatchObject(被问);
    expect(await 份数()).toBe(1);
  });
  it("合同号没填、同类型同额：先问；金额或币种不同不问", async () => {
    await 录(销售, { amount: 10000 });
    expect(await 录(销售, { amount: 10000 })).toMatchObject(被问);
    expect(await 录(销售, { amount: 10001 })).toMatchObject({ ok: true });
    expect(await 录(销售, { amount: 10000, currency: "USD" })).toMatchObject({ ok: true });
  });
  it("旧的已作废：不问；重录的那份生效后，再录一份要问", async () => {
    const a = await 录(销售, { contractNo: "A1", amount: 10000 });
    if (!a.ok) throw new Error(a.error);
    await 以(销售, () => 作废合同(销售, a.id, { 原因: "签错了" }));
    expect(await 录(销售, { contractNo: "A1", amount: 10000 })).toMatchObject({ ok: true });
    expect(await 录(销售, { contractNo: "A1", amount: 10000 })).toMatchObject(被问);
  });
  it("补充协议和主合同同额：不问；同额补充协议录第二份要问", async () => {
    await 录(销售, { amount: 10000 });
    expect(await 录(销售, { kind: "补充协议", amount: 10000 })).toMatchObject({ ok: true });
    expect(await 录(销售, { kind: "补充协议", amount: 10000 })).toMatchObject(被问);
  });
  it("两人同时录：后一个被问", async () => {
    mocks.user = { ...销售 };
    const 们 = await 以(销售, () => Promise.all([0, 1].map(() => 建合同(销售, 项目id, { amount: 10000, currency: "CNY" }))));
    expect(们.filter((r) => r.ok)).toHaveLength(1);
    expect(们.find((r) => !r.ok)).toMatchObject(被问);
    expect(await 份数()).toBe(1);
  });
  it("看不到金额的人：只回不能录，回话里没有金额", async () => {
    await 录(销售, { amount: 10000 });
    const r = await 录(市管, { amount: 10000 });
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty("同款");
    expect(JSON.stringify(r)).not.toMatch(/10,?000/);
  });
  it("页面动作把「照录」带回的 id 交到底", async () => {
    await 录(销售, { amount: 10000 });
    const r = await 以(销售, () => 建合同Action(项目id, { amount: 10000, currency: "CNY" }));
    expect(r).toMatchObject(被问);
    const ids = (r as unknown as { 同款: { ids: string[] } }).同款.ids;
    expect(await 以(销售, () => 建合同Action(项目id, { amount: 10000, currency: "CNY" }, undefined, ids))).toMatchObject({ ok: true });
  });
});
