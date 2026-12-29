/** 财务同意合同变更后，「签好后请上传」进现任负责人的要处理（T-1716）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { 补内贸线 } from "./helpers/seed-line";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 发起变更, 审变更, 撤回变更, 传签好件 } from "@/lib/project/finance-board/contract-change-db";
import { 告诉接手人要传签好件 } from "@/lib/project/finance-board/change-sign-taken";
import { 消息现况们 } from "@/lib/enterprise/notice-live";

type 人 = { id: string; name: string; email: string; role: string };
let 管: 人, 甲: 人, 乙: 人, 财: 人, 财2: 人, 客户id = "", 项目id = "", 合同id = "";
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 件 = { name: "编造签好件.pdf", mime: "application/pdf", 字节: new Uint8Array([37, 80, 68, 70, 45, 49]) };
const 成 = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r as T & { id: string; status: string }; };
/** 发起人默认是负责人；返回变更 id */
const 同意一份 = async (发起人 = 甲) => {
  const r = 成(await 以(发起人, () => 发起变更(发起人, 项目id, { kind: "改金额", contractId: 合同id, amount: 120, currency: "CNY", reason: "客户加量" })));
  const 审 = 发起人.id === 财.id ? 财2 : 财;
  成(await 以(审, () => 审变更(审, r.id, { 同意: true, 看到的: "待审" })));
  return r.id;
};
/** 这个人手上几条「合同变更」消息里，各态几条 */
const 态 = async (u: 人) => {
  const 行 = await prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "contract-change:" } }, select: { id: true, dedupeKey: true } });
  const 现 = await 以(u, () => 消息现况们(u, 行));
  return { 要办: 行.filter((n) => 现[n.id].态 === "要办").map((n) => n.dedupeKey.split(":")[2]), 全: 行.map((n) => 现[n.id].态) };
};
/** 上级直接转：项目跟着走，撤销时按 带过来 还回去 */
const 移交 = async () => 成(await 以(管, () => assignSalesOwner([客户id], 乙.id, null, undefined, { 说明: "测试原因" })) as { ok: true; 带过来?: unknown });

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  甲 = await 建("甲", "SALES", "sales", 管.id);
  乙 = await 建("乙", "SALES", "sales", 管.id);
  财 = await 建("财", "SALES", "admin");
  财2 = await 建("财二", "SALES", "admin");
  开票列表财务.add(财.id); 开票列表财务.add(财2.id);
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.handover_confirm", false);
  await setSetting(可标已开票键, [财.id, 财2.id]);
  await 补内贸线();
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id, followStatus: "待跟进" } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  for (const k of ["finance-mgmt", "finance-proof", "finance-board", 能力表.多合同] as const) await 写能力开关(k, true);
  刷(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete(财.id); 开票列表财务.delete(财2.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("同意后签好后请上传", () => {
  it("负责人发起：同意后自己要办", async () => {
    await 同意一份();
    expect((await 态(甲)).要办).toEqual(["已同意"]);
  });
  it("发起人不是负责人：只看，负责人要办", async () => {
    await 同意一份(财);
    expect((await 态(甲)).要办).toEqual(["已同意"]);
    expect((await 态(财)).要办).toEqual([]);
  });
  it("传了签好件、撤回变更：收掉", async () => {
    const id = await 同意一份();
    成(await 以(甲, () => 传签好件(甲, id, { amount: 120, currency: "CNY", 文件: 件 })));
    expect((await 态(甲)).要办).toEqual([]);
    合同id = (await prisma.entProjectContract.findFirstOrThrow({ where: { status: "生效" } })).id;
    const r = 成(await 以(甲, () => 发起变更(甲, 项目id, { kind: "改金额", contractId: 合同id, amount: 130, currency: "CNY", reason: "再加量" })));
    成(await 以(财, () => 审变更(财, r.id, { 同意: true, 看到的: "待审" })));
    expect((await 态(甲)).要办).toEqual(["已同意"]);
    成(await 以(甲, () => 撤回变更(甲, r.id, "已同意")));
    expect((await 态(甲)).要办).toEqual([]);
  });
  it("传件金额不同回财务重审：负责人收掉，财务出来", async () => {
    const id = await 同意一份();
    expect(成(await 以(甲, () => 传签好件(甲, id, { amount: 110, currency: "CNY", 文件: 件 }))).status).toBe("待重审");
    expect((await 态(甲)).要办).toEqual([]);
    expect((await 态(财)).要办).toEqual(["待重审"]);
  });
  it.each([
    ["丢单", { result: "丢单" }],
    ["取消", { result: "异常状态", exceptionCategoryId: "dispute-cancel" }],
    ["进回收站", { deletedAt: new Date(0) }],
  ])("项目%s：收掉", async (_, data) => {
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    await 同意一份();
    await prisma.project.update({ where: { id: 项目id }, data });
    expect((await 态(甲)).要办).toEqual([]);
  });
  it("换了负责人：新负责人要办、原负责人只看；撤销转让跟着收回", async () => {
    await 同意一份();
    const r = await 移交();
    expect((await 态(乙)).要办).toEqual(["已同意"]);
    expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: 乙.id, dedupeKey: { endsWith: ":接手" } } })).link).toContain("contract-change-card");
    expect((await 态(甲)).要办).toEqual([]);
    expect(await 以(管, () => 撤销改负责人([{ id: 客户id, 值: 甲.id }], 乙.id, r.带过来 as never))).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).ownerId).toBe(甲.id);
    expect((await 态(乙)).全).toEqual([]);
    expect((await 态(甲)).要办).toEqual(["已同意"]);
  });
  it("接手的人收过两回：只一条要办", async () => {
    await 同意一份();
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 乙.id } });
    for (const t of [1_900_000_000_000, 1_900_000_600_000]) await 告诉接手人要传签好件(乙.id, { 项目: [项目id] }, new Date(t));
    expect((await 态(乙)).要办).toEqual(["已同意"]);
  });
  it("一次接几百个客户：合同变更只查一次库", async () => {
    记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
    try { await 告诉接手人要传签好件(乙.id, { 客户: Array.from({ length: 300 }, (_, i) => `编造${i}`) }); await 都等齐(记.们, 记.句); } finally { 记.开 = false; }
    expect(记.句.filter((x) => x.includes("EntContractChange"))).toHaveLength(1);
  });
});
