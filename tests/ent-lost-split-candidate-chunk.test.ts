/**
 * 线索流失细分候选（A-1）：已并掉的项目合并单超过一段（500）时，不再把候选放宽成「全部线索流失」。
 * 主条件（终判无效 / 重复线索节点变更）一句，被并方按 id 分段另取，两部分按 id 合并去重；结果和放宽前读全部再判的一致。
 * 读的行数只和候选个数有关（被并 + 终判 + 重复），不随「手动其他线索流失」涨。数据全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
const 判过 = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/biz-core/lost-split", async (原) => {
  const m = await 原<typeof import("@/lib/biz-core/lost-split")>();
  return {
    ...m,
    线索流失细分: ((行们: readonly unknown[], ...rest: unknown[]) => { 判过.n += 行们.length; return (m.线索流失细分 as (...a: unknown[]) => unknown)(行们, ...rest); }) as typeof m.线索流失细分,
    线索流失细分详: ((行们: readonly unknown[], ...rest: unknown[]) => { 判过.n += 行们.length; return (m.线索流失细分详 as (...a: unknown[]) => unknown)(行们, ...rest); }) as typeof m.线索流失细分详,
  };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 细分候选行, 线索流失细分详 } from "@/lib/biz-core/lost-split";
import { 读项目列表, 读看板一列 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 流失细分列键, 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";

const 被并数 = 600; // > 500
const 其他数 = 1500; // 手动点的其他线索流失：不该被读
const T = new Date("2026-11-20T03:00:00.000Z");
let 管: { id: string; name: string; role: string };
let 被并ids: string[];
let 重复ids: string[];
let 其他ids: string[];

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const u = await prisma.user.create({ data: { email: "gl@t", name: "管理员", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  管 = { id: u.id, name: u.name, role: "ADMIN" };
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 管.id } });
  const 行 = (名: string, i: number) => ({ name: `${名}${i}`, customerId: c.id, ownerId: 管.id, creatorId: 管.id, phase: "线索", node: "线索验证", result: "线索流失", closedAt: T, amount: 10 });
  await prisma.project.createMany({ data: [
    ...Array.from({ length: 被并数 }, (_, i) => 行("被并", i)),
    ...Array.from({ length: 5 }, (_, i) => 行("重复", i)),
    ...Array.from({ length: 其他数 }, (_, i) => 行("其他", i)),
  ] });
  const 取 = async (前缀: string) => (await prisma.project.findMany({ where: { name: { startsWith: 前缀 } }, orderBy: { id: "asc" }, select: { id: true } })).map((p) => p.id);
  被并ids = await 取("被并");
  重复ids = await 取("重复");
  其他ids = await 取("其他");
  await prisma.entCustomerMerge.createMany({ data: 被并ids.map((fromId) => ({ kind: "项目", fromId, intoId: 其他ids[0], status: "已合并", byUserId: 管.id, fromName: "被并", detail: "{}", at: T })) });
  // 重复里前 2 个又是被并方（同一个项目既在合并名单又在终判里：两部分合并时按 id 去重）
  await prisma.entLeadVerify.createMany({ data: 重复ids.map((projectId) => ({ projectId, verdict: "无效线索", finalResult: "无效线索", invalidReason: "重复线索", finalAt: T })) });
  await prisma.entLeadVerify.create({ data: { projectId: 被并ids[0], verdict: "无效线索", finalResult: "无效线索", invalidReason: "重复线索", finalAt: T } });
});
afterAll(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 作为 = <T2,>(fn: () => Promise<T2>) => { mocks.user = { ...mocks.user, id: 管.id, name: 管.name, role: 管.role }; 忘掉企业版范围(); return 以谁的身份(管.id, fn); };

/** 记下这段时间里交给 线索流失细分 / 线索流失细分详 判的行数（候选取回多少行，就判多少行） */
async function 数读行<T2>(fn: () => Promise<T2>): Promise<{ 值: T2; 行数: number }> {
  判过.n = 0;
  const 值 = await fn();
  return { 值, 行数: 判过.n };
}

describe(`被并 ${被并数} 个（> 一段 500）、手动其他 ${其他数} 个`, () => {
  it("细分候选行：只回被并 + 终判重复（去重），不含手动其他", async () => {
    const 行们 = await 作为(() => 细分候选行({}, { id: true, closedAt: true }));
    const 集 = new Set(行们.map((r) => r.id));
    expect(行们.length).toBe(集.size); // 去重
    expect([...集].sort()).toEqual([...被并ids, ...重复ids].sort());
    expect(其他ids.some((id) => 集.has(id))).toBe(false);
  });

  it("细分候选行：where 再限一层（只取一部分被并）照样对", async () => {
    const 前 = 被并ids.slice(0, 520);
    const 行们 = await 作为(() => 细分候选行({ id: { in: 前 } }, { id: true }));
    expect(行们.map((r) => r.id).sort()).toEqual([...前].sort());
  });

  it("看板「再看」项目合并列：不读手动其他、结果对", async () => {
    const { 值: r, 行数 } = await 数读行(() => 作为(() => 读看板一列(管, {}, 流失细分列键.项目合并, 0, 20)));
    expect(r?.总).toBe(被并数);
    expect(行数).toBeLessThanOrEqual(被并数 + 重复ids.length + 1);
  });

  it("看板首屏：三列数对、不读手动其他", async () => {
    const { 值: d, 行数 } = await 数读行(() => 作为(() => 读项目列表(管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false })));
    const 列们 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, d.每列);
    const 数 = (k: string) => 列们.find((c) => c.列 === k)!.数;
    expect([数(流失细分列键.项目合并), 数(流失细分列键.重复线索), 数("线索流失")]).toEqual([被并数, 重复ids.length, 其他数]);
    expect(行数).toBeLessThanOrEqual(被并数 + 重复ids.length + 1);
  });

  it("数据页（项目现在）：拆出的合并 / 重复数对、不读手动其他", async () => {
    const { 值: 现, 行数 } = await 数读行(() => 作为(() => 项目现在("CNY")));
    expect(行数).toBeLessThanOrEqual(被并数 + 重复ids.length + 1);
    expect(JSON.stringify(现)).toContain("项目合并");
  });

  it("对拍：候选行判出的类 = 全部线索流失直接判的类（被并、重复、其他数一样）", async () => {
    const 全 = await prisma.project.findMany({ where: { result: "线索流失" }, select: { id: true, result: true, closedAt: true } });
    const 全判 = await 线索流失细分详(全);
    const 候 = await 作为(() => 细分候选行({}, { id: true, result: true, closedAt: true }));
    const 候判 = await 线索流失细分详(候);
    for (const [id, d] of 候判) expect(d).toEqual(全判.get(id));
    const 非其他 = [...全判].filter(([, d]) => d.类 !== "其他线索流失" || d.终判).map(([id]) => id).sort();
    expect([...候判].filter(([, d]) => d.类 !== "其他线索流失" || d.终判).map(([id]) => id).sort()).toEqual(非其他);
  });
});
