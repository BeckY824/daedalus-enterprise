/**
 * SQLite 参数上限（P2029）第二类，续：看板「线索流失」拆列（list.ts 列条件）和必填拦截导出（required-block.ts 读拦截导出）。
 *   - 列条件「id in 分[细]」：超 999 个值、同层又有 team-scope 给受限身份加的 OR pooledAt not null，Prisma 不拆批 → P2029
 *   - 列条件「id notIn 拆走」：达到 1000 个值，不管什么身份都报 P2029
 *   - 读拦截导出 对 Project 的纯 in：项目数过 999、受限身份下炸
 * 修法：列条件超段大小的 id 名单不放进 where，列里一段在内存里按名单过滤；读拦截导出走 分段查。数据全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表, 读看板一列 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 流失细分列键, 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 读拦截导出 } from "@/lib/biz-core/required-block";
import fs from "node:fs";
import path from "node:path";

const N = 1100; // 被并 N 个（> 999）；另有重复线索 / 其他各几个
const T = new Date("2026-11-20T03:00:00.000Z");
let 总管: { id: string; name: string; role: string };
let 甲: { id: string; name: string; role: string };
let 被并ids: string[];
let 其他ids: string[];
let 重复ids: string[];

const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name: key, role };
};
const 作为 = <T2,>(人: { id: string; name: string; role: string }, fn: () => Promise<T2>) => {
  mocks.user = { ...mocks.user, id: 人.id, name: 人.name, role: 人.role };
  忘掉企业版范围();
  return 以谁的身份(人.id, fn);
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  总管 = await 造人("dir", "ADMIN", "director");
  甲 = await 造人("jia", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 甲.id } });
  const 行 = (名: string, i: number) => ({ name: `${名}${i}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "线索验证", result: "线索流失", closedAt: T, amount: 10 });
  await prisma.project.createMany({ data: [
    ...Array.from({ length: N }, (_, i) => 行("被并", i)),
    ...Array.from({ length: 3 }, (_, i) => 行("重复", i)),
    ...Array.from({ length: 4 }, (_, i) => 行("其他", i)),
  ] });
  const 取 = async (前缀: string) => (await prisma.project.findMany({ where: { name: { startsWith: 前缀 } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { id: true } })).map((p) => p.id);
  被并ids = await 取("被并");
  重复ids = await 取("重复");
  其他ids = await 取("其他");
  // 被并：已合并的项目合并单，at = closedAt；重复：终判无效线索 · 重复线索
  await prisma.entCustomerMerge.createMany({ data: 被并ids.map((fromId) => ({ kind: "项目", fromId, intoId: 其他ids[0], status: "已合并", byUserId: 总管.id, fromName: "被并", detail: "{}", at: T })) });
  await prisma.entLeadVerify.createMany({ data: 重复ids.map((projectId) => ({ projectId, verdict: "无效线索", finalResult: "无效线索", invalidReason: "重复线索", finalAt: T })) });
});
afterAll(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 身份们 = ["总管理", "受限身份（销售）"] as const;

describe(`线索流失拆列：被并 ${N} 个（> 999）`, () => {
  for (const 名 of 身份们) {
    const 人 = { get id() { return (名 === "总管理" ? 总管 : 甲).id; }, get name() { return (名 === "总管理" ? 总管 : 甲).name; }, get role() { return (名 === "总管理" ? 总管 : 甲).role; } };
    it(`${名}：「再看」项目合并列（id in 分[细]）不报 P2029、总数和取回对`, async () => {
      const r = await 作为(人, () => 读看板一列(人, {}, 流失细分列键.项目合并, 0, 20));
      expect(r?.总).toBe(N);
      expect(r!.行).toHaveLength(20);
      expect(r!.行.every((x) => 被并ids.includes(x.id))).toBe(true);
      expect(r!.行.map((x) => x.id)).toEqual(被并ids.slice(0, 20)); // 默认序
    });
    it(`${名}：「再看」线索流失其余列（id notIn 拆走，${N + 3} 个）不报 P2029、只剩其他`, async () => {
      const r = await 作为(人, () => 读看板一列(人, {}, "线索流失", 0, 20));
      expect(r?.总).toBe(4);
      expect(r!.行.map((x) => x.id).sort()).toEqual([...其他ids].sort());
    });
    it(`${名}：「再看」从第 1000 个起翻页，偏移照常`, async () => {
      const r = await 作为(人, () => 读看板一列(人, {}, 流失细分列键.项目合并, 1090, 20));
      expect(r!.行.map((x) => x.id)).toEqual(被并ids.slice(1090, 1100));
    });
    it(`${名}：首屏（每列取数）不报 P2029，三列各取对`, async () => {
      const d = await 作为(人, () => 读项目列表(人, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
      const 列们 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, d.每列);
      const 列 = (k: string) => 列们.find((c) => c.列 === k)!;
      expect([列(流失细分列键.项目合并).数, 列(流失细分列键.重复线索).数, 列("线索流失").数]).toEqual([N, 3, 4]);
      expect(列(流失细分列键.项目合并).行).toHaveLength(20);
      expect(列(流失细分列键.项目合并).行.map((x) => x.id)).toEqual(被并ids.slice(0, 20));
      expect(列(流失细分列键.重复线索).行.map((x) => x.id).sort()).toEqual([...重复ids].sort());
      expect(列("线索流失").行.map((x) => x.id).sort()).toEqual([...其他ids].sort()); // 小列（≤20）走内存滤后并进 id 查
      expect(d.总数).toBe(N + 7);
    });
    it(`${名}：按负责人排的「再看」也走内存名单，不报 P2029`, async () => {
      const r = await 作为(人, () => 读看板一列(人, { sort: "owner-asc" }, 流失细分列键.项目合并, 0, 20));
      expect(r!.行).toHaveLength(20);
      const q = await 作为(人, () => 读看板一列(人, { sort: "owner-asc" }, "线索流失", 0, 20));
      expect(q!.行).toHaveLength(4);
    });
  }
});

describe("必填拦截导出：被拦项目 > 999 个", () => {
  it("总管理身份：读拦截导出 不报 P2029，项目名都带出来", async () => {
    const ids = [...被并ids, ...其他ids].slice(0, N);
    await prisma.entRequiredBlock.createMany({ data: ids.map((projectId, i) => ({ at: new Date(T.getTime() + i * 1000), userId: 甲.id, projectId, phase: "线索", node: "线索验证", kind: "节点必填", missing: "[]", entry: "完成节点" })) });
    const d = await 作为(总管, () => 读拦截导出(new Date(T.getTime() - 86_400_000), new Date(T.getTime() + 86_400_000)));
    expect(d.汇总.项目数).toBe(N);
    expect(d.明细.行).toHaveLength(N);
    expect(d.明细.行.every((r) => /^(被并|其他)\d+$/.test(r[4]))).toBe(true); // 项目名都取到、没有「（已删）」
  });
});

describe("静态：list.ts 列条件里剩下的两处 in / notIn 必须先过段大小", () => {
  it("id in 分[细] 和 id notIn 拆走 各自前面都有「length > 大名单线」分流（阈值默认 = SQL_每段，board-lost 支可调）（守卫基线里这两行没删，靠这条钉住）", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "..", "src/lib/project/list.ts"), "utf8");
    const 体 = 源.slice(源.indexOf("function 列条件("), 源.indexOf("type 落列组"));
    expect(体.match(/\.length > 大名单线/g)?.length).toBe(2);
    expect(体).toMatch(/分\[细\]\.length > 大名单线 \? \{ 条: 基, 滤/);
    expect(体).toMatch(/拆走\.length > 大名单线 \? \{ 条: 基, 滤/);
  });
});
