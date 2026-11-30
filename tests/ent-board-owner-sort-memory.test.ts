/**
 * 看板「再看」按负责人排（owner-asc / owner-desc）：名单超一段（500）走的内存路径（列里一段 → 按负责人取ids内存），
 * 要和名单小时走 SQL 的路径（按负责人取ids）排的顺序一致：负责人按名字拼音位次、同一位照默认序（最近改过在前，id 倒序）。
 * 3 位负责人、被并 600 个（> 500）分别 150 / 200 / 250 个；整列翻页拼起来要和期望的整列顺序逐个相同，翻页边界跨人也要对。
 * 小名单（重复线索 7 个，SQL 路径）同三位负责人，同一个人序：两条路径的负责人顺序互相对得上。数据全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读看板一列 } from "@/lib/project/list";
import { 流失细分列键 } from "@/lib/project/board";

const T = new Date("2026-11-20T03:00:00.000Z");
const 每人数: Record<string, number> = { 丙: 150, 甲: 200, 乙: 250 }; // 拼音：丙 bing < 甲 jia < 乙 yi
const 升序名 = ["丙", "甲", "乙"];
let 总管: { id: string; name: string; role: string };
const 人id: Record<string, string> = {};
let 被并ids: string[];
let 重复ids: string[];

const 造人 = async (key: string, name: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, role };
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  总管 = await 造人("dir", "总管", "ADMIN", "director");
  for (const [k, 名] of [["a", "丙"], ["b", "甲"], ["c", "乙"]] as const) 人id[名] = (await 造人(k, 名, "SALES", "sales")).id;
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 人id["丙"] } });
  const 行 = (名: string, i: number, 负责: string) => ({ name: `${名}${i}`, customerId: c.id, ownerId: 人id[负责], creatorId: 人id[负责], phase: "线索", node: "线索验证", result: "线索流失", closedAt: T, amount: 10 });
  const 被并行 = 升序名.flatMap((名) => Array.from({ length: 每人数[名] }, (_, i) => 行(`被并${名}`, i, 名)));
  const 重复行 = [["丙", 2], ["甲", 3], ["乙", 2]].flatMap(([名, n]) => Array.from({ length: n as number }, (_, i) => 行(`重复${名}`, i, 名 as string)));
  // 分批造，updatedAt 各不相同（默认序里的次序有区分度）
  for (const 批 of [...被并行, ...重复行]) await prisma.project.create({ data: 批 });
  被并ids = (await prisma.project.findMany({ where: { name: { startsWith: "被并" } }, select: { id: true } })).map((p) => p.id);
  重复ids = (await prisma.project.findMany({ where: { name: { startsWith: "重复" } }, select: { id: true } })).map((p) => p.id);
  await prisma.entCustomerMerge.createMany({ data: 被并ids.map((fromId) => ({ kind: "项目", fromId, intoId: 被并ids[0], status: "已合并", byUserId: 总管.id, fromName: "被并", detail: "{}", at: T })) });
  await prisma.entLeadVerify.createMany({ data: 重复ids.map((projectId) => ({ projectId, verdict: "无效线索", finalResult: "无效线索", invalidReason: "重复线索", finalAt: T })) });
}, 120_000);
afterAll(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 作为 = <T2,>(fn: () => Promise<T2>) => { mocks.user = { ...mocks.user, id: 总管.id, name: 总管.name, role: 总管.role }; 忘掉企业版范围(); return 以谁的身份(总管.id, fn); };

/** 期望的整列：负责人按给定名字序，每位里照默认序（updatedAt 倒序、id 倒序） */
async function 期望(ids: string[], 名序: string[]) {
  const 出: string[] = [];
  for (const 名 of 名序) {
    const 行们 = await prisma.project.findMany({ where: { id: { in: ids }, ownerId: 人id[名] }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { id: true } });
    出.push(...行们.map((r) => r.id));
  }
  return 出;
}
async function 整列(sort: string, 列: string, 总: number) {
  const 出: string[] = [];
  for (let 偏 = 0; 偏 < 总; 偏 += 100) {
    const r = await 作为(() => 读看板一列(总管, { sort }, 列, 偏, 100));
    出.push(...r!.行.map((x) => x.id));
  }
  return 出;
}

describe("按负责人排：名单 600（内存路径）和小名单（SQL 路径）顺序一致", () => {
  it("owner-asc：内存路径整列翻页拼起来 = 负责人拼音升序 + 每位默认序", async () => {
    expect(await 整列("owner-asc", 流失细分列键.项目合并, 600)).toEqual(await 期望(被并ids, 升序名));
  });
  it("owner-desc：整列倒过来的人序，每位里仍照默认序", async () => {
    expect(await 整列("owner-desc", 流失细分列键.项目合并, 600)).toEqual(await 期望(被并ids, [...升序名].reverse()));
  });
  it("翻页边界跨人（丙 150 / 甲 200）：偏移 140 取 30 = 丙最后 10 个 + 甲头 20 个", async () => {
    const 全 = await 期望(被并ids, 升序名);
    const r = await 作为(() => 读看板一列(总管, { sort: "owner-asc" }, 流失细分列键.项目合并, 140, 30));
    expect(r!.行.map((x) => x.id)).toEqual(全.slice(140, 170));
    const 末 = await 作为(() => 读看板一列(总管, { sort: "owner-asc" }, 流失细分列键.项目合并, 590, 100));
    expect(末!.行.map((x) => x.id)).toEqual(全.slice(590));
  });
  it("小名单走 SQL 路径（重复线索 7 个，同三位负责人）：人序同为 丙 → 甲 → 乙，两条路径的人序对得上", async () => {
    const 升 = await 整列("owner-asc", 流失细分列键.重复线索, 7);
    expect(升).toEqual(await 期望(重复ids, 升序名));
    const 降 = await 整列("owner-desc", 流失细分列键.重复线索, 7);
    expect(降).toEqual(await 期望(重复ids, [...升序名].reverse()));
  });
});
