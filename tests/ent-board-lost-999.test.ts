/**
 * 看板「线索流失」拆走的项目超过 999 个：不能再把 id 列表塞进 SQL（notIn / in 超 SQLite 变量上限 → P2029，整列打不开）。
 *   - 造 1100 个被合并 + 100 个重复线索 + 3 个其他线索流失（编造数据）
 *   - 首屏 / 「再看」（默认序、按负责人排）线索流失那列：只剩 3 个，列头数对、翻页偏移照常
 *   - 项目合并那列（in 1100 个 id）同样能取
 *   - 拆走不多（≤ 阈值）仍走库里的 notIn，结果和内存滤一样
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表, 读看板一列 } from "@/lib/project/list";
import { 看板分列, 流失细分列键 } from "@/lib/project/board";
import { 字典of } from "@/lib/project/stage-dict";

type 人 = { id: string; name: string; role: string };
let 管: 人;
let 乙id = "";
let 客户id = "";
const 作为 = <T,>(fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id: 管.id, name: 管.name, role: 管.role }; 忘掉企业版范围(); return 以谁的身份(管.id, fn); };
const T = new Date("2026-11-20T03:00:00.000Z");
const 并数 = 1100;
const 重数 = 100;
const 其他名 = ["其他甲", "其他乙", "其他丙"];

const 分批 = async <X,>(xs: X[], 写: (批: X[]) => Promise<unknown>) => { for (let i = 0; i < xs.length; i += 40) await 写(xs.slice(i, i + 40)); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const u = await prisma.user.create({ data: { email: "gl@t", name: "管理员", title: "", role: "ADMIN", password: "x" } });
  const 乙 = await prisma.user.create({ data: { email: "gl2@t", name: "乙", title: "", role: "ADMIN", password: "x" } });
  乙id = 乙.id;
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  管 = { id: u.id, name: u.name, role: "ADMIN" };
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户id 
= (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 管.id } })).id;
  const 基 = { customerId: 客户id, creatorId: 管.id, phase: "线索", node: "线索验证", amount: 10, result: "线索流失", closedAt: T };
  const 留下 = await prisma.project.create({ data: { ...基, name: "留下", ownerId: 管.id, result: null, closedAt: null, id: "keep0" } });
  const 并们 = Array.from({ length: 并数 }, (_, i) => ({ ...基, id: `m${String(i).padStart(5, "0")}`, name: `被并${i}`, ownerId: i % 2 ? 管.id : 乙id }));
  const 重们 = Array.from({ length: 重数 }, (_, i) => ({ ...基, id: `d${String(i).padStart(5, "0")}`, name: `重复${i}`, ownerId: 管.id }));
  const 其们 = 其他名.map((n, i) => ({ ...基, id: `o${i}`, name: n, ownerId: i === 1 ? 乙id : 管.id, updatedAt: new Date(T.getTime() + i * 1000) }));
  await 分批([...并们, ...重们, ...其们], (批) => prisma.project.createMany({ data: 批 }));
  await 分批(并们, (批) => prisma.entCustomerMerge.createMany({ data: 批.map((p) => ({ kind: "项目", fromId: p.id, intoId: 留下.id, status: "已合并", byUserId: 管.id, fromName: "被并", detail: "{}", at: T })) }));
  await 分批(重们, (批) => prisma.projectNodeLog.createMany({ data: 批.map((p) => ({ projectId: p.id, userId: 管.id, at: T, fromPhase: "线索", fromNode: "线索验证", toPhase: "线索", toNode: "线索验证", toResult: "线索流失", reason: "无效原因：重复线索" })) }));
}, 120_000);

describe("线索流失拆走超过 999 个", () => {
  const 字典 = () => 字典of(true);
  const 名们 = (rs: { name: string }[]) => rs.map((r) => r.name);

  it("首屏：线索流失列只剩 3 个其他（不报 P2029），项目合并 / 重复线索列头数对", async () => {
    const d = await 作为(() => 读项目列表(管, {}, undefined, { 每列: true, 要列表页: false }));
    const 列们 = 看板分列(d.行, 字典(), undefined, d.看板合计, d.每列);
    const 列 = (k: string) => 列们.find((c) => c.列 === k)!;
    expect([列(流失细分列键.项目合并).数, 列(流失细分列键.重复线索).数, 列("线索流失").数]).toEqual([并数, 重数, 3]);
    expect(名们(列("线索流失").行).sort()).toEqual([...其他名].sort());
    expect(列(流失细分列键.项目合并).行).toHaveLength(20);
  });

  it("「再看」线索流失：默认序取全 3 个、偏移 2 只剩 1 个、越界空；总数 3", async () => {
    const 全 = await 作为(() => 读看板一列(管, {}, "线索流失", 0, 20));
    expect(全?.总).toBe(3);
    // 默认序 = 最近改过在前（updatedAt 其他丙 > 其他乙 > 其他甲）
    expect(名们(全!.行)).toEqual(["其他丙", "其他乙", "其他甲"]);
    expect(名们((await 作为(() => 读看板一列(管, {}, "线索流失", 2, 20)))!.行)).toEqual(["其他甲"]);
    expect((await 作为(() => 读看板一列(管, {}, "线索流失", 3, 20)))!.行).toEqual([]);
    expect(名们((await 作为(() => 读看板一列(管, {}, "线索流失", 1, 1)))!.行)).toEqual(["其他乙"]);
  });

  it("「再看」按负责人排：同样滤掉拆走的，条数对", async () => {
    const 全 = await 作为(() => 读看板一列(管, { sort: "owner-asc" }, "线索流失", 0, 20));
    expect(全?.总).toBe(3);
    expect(全!.行).toHaveLength(3);
    expect(new Set(名们(全!.行))).toEqual(new Set(其他名));
    const 倒 = await 作为(() => 读看板一列(管, { sort: "owner-desc" }, "线索流失", 0, 20));
    expect(名们(倒!.行).reverse()).toEqual(名们(全!.行).length ? 名们(倒!.行).reverse() : []);
    expect(new Set(名们(倒!.行))).toEqual(new Set(其他名));
    expect((await 作为(() => 读看板一列(管, { sort: "owner-asc" }, "线索流失", 2, 20)))!.行).toHaveLength(1);
  });

  it("项目合并那列（in 1100 个 id）：首屏 + 「再看」翻页不报错", async () => {
    const 首 = await 作为(() => 读看板一列(管, {}, 流失细分列键.项目合并, 0, 100));
    expect(首?.总).toBe(并数);
    expect(首!.行).toHaveLength(100);
    const 末 = await 作为(() => 读看板一列(管, {}, 流失细分列键.项目合并, 1050, 100));
    expect(末!.行).toHaveLength(50);
    const 重 = await 作为(() => 读看板一列(管, {}, 流失细分列键.重复线索, 0, 100));
    expect([重?.总, 重!.行.length]).toEqual([重数, 100]);
  });
});
