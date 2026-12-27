/** T-1269：项目单独在公海、分给别人后，客户负责人收一条；分给他本人、他自己动手、已停用的不发；撤销收回没读的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 写库前: null as null | (() => Promise<void>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
/** 钉住老签约 在各道事务前检查之后、写库事务之前跑：借它造「两个人同时操作」 */
vi.mock("@/lib/contract-owner", async (原) => ({ ...(await 原<object>()), 钉住老签约: async () => { await mocks.写库前?.(); } }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
import { 原负责人挡着 } from "@/lib/project/pool-owner";
import { 领不回几句 } from "@/lib/enterprise/pool-rules";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
/** 固定时钟（毫秒），回避按北京自然日、冷却按满 90×24 小时，都从它往前推 */
const 现在 = 1_800_000_000_000;
const 一天 = 86_400_000;
const 公海项目 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  const p = await prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  销管 = await 造人("mgr", "SALES", "sales_mgr,sales", "内贸");
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { mocks.写库前 = null; vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 知会 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "pool-assign-owner:" } } });

describe("公海项目分给别人：知会客户负责人", () => {
  // 通知的 createdAt、领取留痕的 at 是库的真时钟，撤销按注入的时钟卡时限：对齐到同一个钟
  const 对钟 = async () => { await prisma.entNotice.updateMany({ data: { createdAt: new Date(现在) } }); await prisma.projectNodeLog.updateMany({ where: { kind: "pool-claim" }, data: { at: new Date(现在) } }); };
  it("客户负责人收一条，带客户链接；撤销后没读的收回", async () => {
    const 接手 = await 造人("ns2", "SALES", "sales", "内贸");
    const p = await 公海项目(系统管理员);
    const q = await 公海项目(系统管理员);
    const r = await 以(销管, () => 分配公海项目([p.id, q.id], 接手.id));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const 收 = await 知会(销售.id);
    expect(收).toHaveLength(1);
    expect(收[0].title).toContain("2 个公海项目分给了 名-ns2");
    await 对钟();
    const u = await 以(销管, () => 撤销公海项目("分配", [p.id, q.id], 接手.id));
    expect(u, JSON.stringify(u)).toMatchObject({ ok: true, updated: 2 });
    for (const id of [p.id, q.id]) expect(await 项目归(id)).not.toBe(接手.id);
    expect(await 知会(销售.id)).toHaveLength(0);
  });

  it("接手人已推进、没撤成：通知留着", async () => {
    const 接手 = await 造人("ns2", "SALES", "sales", "内贸");
    const p = await 公海项目(系统管理员);
    expect((await 以(销管, () => 分配公海项目([p.id], 接手.id))).ok).toBe(true);
    await 对钟();
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 接手.id, at: new Date(现在 + 1000), kind: "node", toPhase: p.phase, toNode: p.node } });
    vi.setSystemTime(现在 + 2000);
    const u = await 以(销管, () => 撤销公海项目("分配", [p.id], 接手.id));
    expect(u, JSON.stringify(u)).toMatchObject({ ok: true, updated: 0, unchanged: 1 });
    expect(await 项目归(p.id)).toBe(接手.id);
    expect(await 知会(销售.id)).toHaveLength(1);
  });

  it.each([
    ["整批撤回：收回", false, 0],
    ["最后一个没撤成：留着", true, 1],
  ] as const)("同一位负责人一批 25 个项目，%s", async (_, 推进, 剩) => {
    const 接手 = await 造人("ns2", "SALES", "sales", "内贸");
    const 们: Awaited<ReturnType<typeof 公海项目>>[] = [];
    for (let i = 0; i < 25; i++) 们.push(await 公海项目(系统管理员));
    const ids = 们.map((p) => p.id);
    expect((await 以(销管, () => 分配公海项目(ids, 接手.id))).ok).toBe(true);
    await 对钟();
    // 推进 id 最大的那个：25 个 id 串起来过 600 字，键要是截短了，排在后面的撤没撤成就核不到
    const 末 = [...们].sort((a, b) => (a.id < b.id ? -1 : 1))[24];
    if (推进) await prisma.projectNodeLog.create({ data: { projectId: 末.id, userId: 接手.id, at: new Date(现在 + 1000), kind: "node", toPhase: 末.phase, toNode: 末.node } });
    vi.setSystemTime(现在 + 2000);
    const u = await 以(销管, () => 撤销公海项目("分配", ids, 接手.id));
    expect(u, JSON.stringify(u)).toMatchObject({ ok: true, updated: 25 - 剩 });
    expect(await 知会(销售.id)).toHaveLength(剩);
  });

  it("分给客户负责人本人、负责人自己动手、已停用：都不发", async () => {
    const 接手 = await 造人("ns2", "SALES", "sales", "内贸");
    const a = await 公海项目(系统管理员);
    expect((await 以(销管, () => 分配公海项目([a.id], 销售.id))).ok).toBe(true);
    const b = await 公海项目(系统管理员);
    await prisma.customer.update({ where: { id: b.customerId }, data: { salesOwnerId: 销管.id } });
    expect((await 以(销管, () => 分配公海项目([b.id], 接手.id))).ok).toBe(true);
    const c = await 公海项目(系统管理员);
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } });
    expect((await 以(销管, () => 分配公海项目([c.id], 接手.id))).ok).toBe(true);
    expect(await 项目归(c.id)).toBe(接手.id);
    expect(await 知会(销售.id)).toHaveLength(0);
    expect(await 知会(销管.id)).toHaveLength(0);
  });
});
