/**
 * 市场转客户随客户走的项目算进接手销售的持有数（M-公海-18，客户 11-29）：
 * 超了上限不拦转让、转成，只记一条「超上限」标记；不超不记；转完之后他再领公海按含随转项目的数核上限；原有拦截（同事待分配）不变
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 持有数 } from "@/lib/project/db";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 领取 } from "@/app/(app)/customers/pool-actions";
import { 超上限标记 } from "@/lib/enterprise/market-transfer";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 市场: 人;
let 甲: 人;
let 乙: 人;
let 丙: 人;

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
const 客户 = async (ownerId: string) => {
  序号 += 1;
  return (await prisma.customer.create({ data: { name: `客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: ownerId } })).id;
};
const 项目 = async (customerId: string, ownerId: string, extra: Record<string, unknown> = {}) => {
  序号 += 1;
  return (await prisma.project.create({ data: { name: `项目${序号}`, customerId, ownerId, creatorId: ownerId, ...extra } })).id;
};
const 待办 = async (customerId: string, ownerId: string) => (await prisma.task.create({ data: { title: "打电话", customerId, ownerId } })).id;
const 客户负责人 = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;
const 负责人of = async (p: string) => (await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId;
const 先有 = async (u: 人, n: number) => { for (let i = 0; i < n; i++) await 项目(await 客户(u.id), u.id); };
const 上限 = async (n: number) => {
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: n } });
  invalidateSettingsCache();
};
/** 客户公海里的客户（原负责人 乙），名下 n 个线索公海里的项目：领 / 分客户一起带走 */
const 公海客户 = async (n: number) => {
  const c = await 客户(乙.id);
  for (let i = 0; i < n; i++) await 项目(c, 乙.id, { pooledAt: new Date() });
  await prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
  return c;
};
/** 线索公海里的项目（客户不在客户公海，归 乙） */
const 公海项目 = async () => 项目(await 客户(乙.id), 乙.id, { pooledAt: new Date() });

async function 起步() {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管理", "ADMIN", "director");
  市场 = await 造人("mkt", "市场同事", "SALES", "marketing_mgr");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales");
  乙 = await 造人("yi", "销售乙某", "SALES", "sales");
  丙 = await 造人("bing", "销售丙某", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
}
beforeEach(起步);
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });


const 标记们 = (谁: string) => prisma.auditLog.findMany({ where: { entity: 超上限标记, entityId: 谁 } });
/** 市场名下一位客户，挂着市场自己在推的 n 个项目 */
const 市场客户 = async (n: number) => {
  const c = await 客户(市场.id);
  for (let i = 0; i < n; i++) await 项目(c, 市场.id);
  return c;
};

describe("市场转客户：随客户走的项目算持有、超了不拦只标记", () => {
  it("接待分配：上限 2、甲手上 1、客户带 3 个市场在推项目 → 照样转成，甲持有 4，记一条超 2 个的标记", async () => {
    await 上限(2);
    await 先有(甲, 1);
    const c = await 市场客户(3);
    const r = await 以(市场, () => assignSalesOwner([c], 甲.id));
    expect(r).toMatchObject({ ok: true });
    expect(await 客户负责人(c)).toBe(甲.id);
    expect(await 持有数(prisma, 甲.id)).toBe(4);
    const 标 = await 标记们(甲.id);
    expect(标).toHaveLength(1);
    expect(标[0]).toMatchObject({ userId: 市场.id, action: "over-cap" });
    expect(JSON.parse(标[0].detail!)).toMatchObject({ customerId: c, 超: 2, 持有: 4, 上限: 2, 随转: 3 });
    // 悬停原样显示 summary：不含客户名（跨部门销管看得到全组织候选人），只写这次多超几个和转入后持有 / 上限
    const 客户名 = (await prisma.customer.findUniqueOrThrow({ where: { id: c } })).name;
    expect(标[0].summary).not.toContain(客户名);
    expect(标[0].summary).toBe(`${甲.name}这次转入 3 个项目，多超 2 个（转入后持有 4 / 上限 2）`);
  });

  it("没超不标：上限 5、甲手上 1、带 3 个 → 持有 4，没有标记", async () => {
    await 上限(5);
    await 先有(甲, 1);
    const c = await 市场客户(3);
    expect(await 以(市场, () => assignSalesOwner([c], 甲.id))).toMatchObject({ ok: true });
    expect(await 持有数(prisma, 甲.id)).toBe(4);
    expect(await 标记们(甲.id)).toHaveLength(0);
  });

  it("没开持有上限：不标", async () => {
    await 先有(甲, 3);
    const c = await 市场客户(3);
    expect(await 以(市场, () => assignSalesOwner([c], 甲.id))).toMatchObject({ ok: true });
    expect(await 标记们(甲.id)).toHaveLength(0);
  });

  it("转完之后甲再领公海项目：按含随转项目的数核上限，拦下", async () => {
    await 上限(3);
    const c = await 市场客户(3);
    expect(await 以(市场, () => assignSalesOwner([c], 甲.id))).toMatchObject({ ok: true });
    expect(await 持有数(prisma, 甲.id)).toBe(3);
    const 公 = await 公海项目();
    const r = await 以(甲, () => 领取([], false, [公]));
    expect(JSON.stringify(r)).toContain("持有上限");
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 公 } })).toMatchObject({ pooledAt: expect.any(Date) });
    expect(await 持有数(prisma, 甲.id)).toBe(3);
  });

  it("原有拦截不变：同事待分配的项目让他超上限，接待分配照样整批拦、不标", async () => {
    await 上限(2);
    await 先有(甲, 1);
    const c = await 客户(市场.id);
    await 项目(c, 丙.id, { awaitAssignAt: new Date() });
    await 项目(c, 丙.id, { awaitAssignAt: new Date() });
    const r = await 以(市场, () => assignSalesOwner([c], 甲.id));
    expect(r).toMatchObject({ ok: false });
    expect(await 客户负责人(c)).toBe(市场.id);
    expect(await 标记们(甲.id)).toHaveLength(0);
  });

  it("总管理转给他（换负责人只走「转让」，12-22 起客户详情改负责人被挡）+ 只给他设了每人上限 5（默认 999）：持有 4 + 3 个带过去 = 7，记留痕，悬停读的是留痕句、不是兜底句", async () => {
    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 999, 每人上限: { [甲.id]: 5 } } });
    invalidateSettingsCache();
    await 先有(甲, 4);
    const c = await 市场客户(3);
    expect(await 以(总管, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true });
    expect(await 持有数(prisma, 甲.id)).toBe(7);
    const 标 = await 标记们(甲.id);
    expect(标).toHaveLength(1);
    expect(标[0].summary).toBe(`${甲.name}这次转入 3 个项目，多超 2 个（转入后持有 7 / 上限 5）`);
  });
});
