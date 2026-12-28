/** T-0553 客户星标：列表取数（只看点亮的、点亮的排前、下一步时间），列表 / 快路 / 上下位 / 全选 / 导出一致 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { 下一步墙钟 } from "@/lib/project/next-step-time";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  在请求: false,
  视图中: false,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: () => undefined };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => mocks.视图中 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomersPage from "@/app/(app)/customers/page";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 关键词分页, 认得的条件, 客户筛选条件 } from "@/app/(app)/customers/query";
import { 客户列表取页 } from "@/app/(app)/customers/[id]/adjacent";
import { 取全部客户ids } from "@/app/(app)/customers/actions";
import { 导出客户 } from "@/app/(app)/customers/export-action";
import { 星前分页 } from "@/lib/customer-star-list";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 切换收藏 } from "@/app/(app)/favorites";

type 人 = typeof mocks.user;
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: null } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
type 行 = { id: string; name: string; 下一步?: { projectId: string; at: string | null } | null; 星?: boolean };
type 视图参数 = { rows: 行[]; total: number; filters: Record<string, string> };

const 当 = async <T>(谁: 人, 做: () => Promise<T>): Promise<T> => {
  mocks.user = { ...谁 };
  mocks.在请求 = true;
  try { return await 以谁的身份(谁.id, 做); } finally { mocks.在请求 = false; }
};
const 打开 = (sp: Record<string, string>, 谁: 人 = 甲) =>
  当(谁, async () => ((await (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never)) as { props: 视图参数 }).props);
const 名们 = (p: 视图参数) => p.rows.map((r) => r.name);

let 总管: 人, 甲: 人;
let c: string[] = [];
const 时 = (n: number) => new Date(1_800_000_000_000 + n * 86_400_000);
const 点亮 = (who: 人, i: number) => prisma.customerStar.create({ data: { userId: who.id, customerId: c[i] } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.视图中 = false;
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  总管 = await 造人("boss", "admin");
  甲 = await 造人("jia", "sales");
  忘掉企业版范围();
  c = [];
  // 客0 最早建档、客4 最晚：默认序是 4 3 2 1 0
  for (let i = 0; i < 5; i++) c.push((await prisma.customer.create({ data: { name: `客${i}`, salesOwnerId: 甲.id, phone: `1370000000${i}`, createdAt: 时(i) } })).id);
  await 点亮(甲, 0);
  await 点亮(甲, 2);
  await 点亮(总管, 4);
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("只看点亮的 / 点亮的排前", () => {
  it("star=1 只出本人点亮的；总数、关键词、全选、导出、上下位一致", async () => {
    for (const sp of [{ star: "1" }, { star: "1", keyword: "客" }] as Record<string, string>[]) {
      const p = await 打开(sp);
      expect(名们(p)).toEqual(["客2", "客0"]);
      expect(p.total).toBe(2);
      expect(p.filters.star).toBe("1");
      const 取 = await 当(甲, async () => (await 客户列表取页(sp))!(1));
      expect(取.ids).toEqual([c[2], c[0]]);
    }
    const 全 = await 当(甲, () => 取全部客户ids({ star: "1" }));
    expect(全.ok && [...全.ids].sort()).toEqual([c[0], c[2]].sort());
    // 导出只给总管理：另造一位，只出他自己点亮的那一位
    const 总 = await 造人("zong", "director");
    忘掉企业版范围();
    await 点亮(总, 3);
    const 导 = await 当(总, () => 导出客户({ star: "1" }));
    expect(导.ok ? 导.rows.map((r) => r.name) : 导).toEqual(["客3"]);
    expect(await 当(甲, () => 认得的条件({ star: "1", starTop: "1" }, 甲.id))).toEqual({ star: "1", starTop: "1" });
  });

  it("starTop=1：点亮的在前，两段各按原排序；默认、关键词、别的排序、上下位一致", async () => {
    const 默认 = ["客2", "客0", "客4", "客3", "客1"];
    for (const [sp, 序] of [
      [{ starTop: "1" }, 默认],
      [{ starTop: "1", keyword: "客" }, 默认],
      [{ starTop: "1", sort: "created-asc" }, ["客0", "客2", "客1", "客3", "客4"]],
      // 先排出全部 id 的三种：期望 = 不带 starTop 的次序里把点亮的提前
      [{ starTop: "1", sort: "amount-asc" }, null],
      [{ starTop: "1", sort: "in-desc" }, null],
      [{ starTop: "1", sort: "node-asc" }, null],
    ] as [Record<string, string>, string[] | null][]) {
      const p = await 打开(sp);
      const 原 = 序 ?? 名们(await 打开({ sort: sp.sort }));
      const 亮 = ["客0", "客2"];
      expect([sp, 名们(p)]).toEqual([sp, 序 ?? [...原.filter((x) => 亮.includes(x)), ...原.filter((x) => !亮.includes(x))]]);
      expect(p.total).toBe(5);
      const 取 = await 当(甲, async () => (await 客户列表取页(sp))!(1));
      expect([sp, 取.ids]).toEqual([sp, p.rows.map((r) => r.id)]);
    }
  });

  it("翻页跨过两段：快路径和 Prisma 路径逐页一致，不重不漏", async () => {
    const 快 = await 当(甲, async () => [1, 2, 3].map(async (n) => (await 关键词分页({ keyword: "客", starTop: "1" }, n, 2))!.ids));
    const 慢 = await 当(甲, async () => Promise.all([1, 2, 3].map(async (n) => (await 星前分页({}, undefined, "CNY", 甲, n, 2)).ids)));
    expect(await Promise.all(快)).toEqual([[c[2], c[0]], [c[4], c[3]], [c[1]]]);
    expect(慢).toEqual([[c[2], c[0]], [c[4], c[3]], [c[1]]]);
  });

  it("切换视图看还没搬过老收藏的人：按他的星，不写库", async () => {
    await prisma.customerStar.deleteMany({ where: { userId: 甲.id } });
    await setSetting(`favorites:${甲.id}`, [c[1], c[3]]);
    mocks.视图中 = true;
    expect(名们(await 打开({ star: "1" }))).toEqual(["客3", "客1"]);
    expect(名们(await 打开({ star: "1", keyword: "客" }))).toEqual(["客3", "客1"]);
    expect(名们(await 打开({ starTop: "1" }))).toEqual(["客3", "客1", "客4", "客2", "客0"]);
    expect(await prisma.customerStar.count({ where: { userId: 甲.id } })).toBe(0);
  });
});

describe("星标的客户：打开列表就看得到，停在哪个范围、在不在公海都数得上", () => {
  it("没点过星的人打开客户列表，原来收藏的客户亮星，并搬进星标表", async () => {
    await prisma.customerStar.deleteMany({ where: { userId: 甲.id } });
    await setSetting(`favorites:${甲.id}`, [c[1], c[3]]);
    expect((await 打开({})).rows.filter((r) => r.星).map((r) => r.name)).toEqual(["客3", "客1"]);
    expect(await prisma.customerStar.count({ where: { userId: 甲.id, openMark: 1 } })).toBe(2);
  });

  it("star=1：别人名下的、公海里的也算，选了「我负责的」也一样；列表、关键词、全选一致", async () => {
    await prisma.customer.update({ where: { id: c[0] }, data: { salesOwnerId: 总管.id } });
    await prisma.customerPool.create({ data: { customerId: c[2], reason: "测试" } });
    await prisma.customerStar.create({ data: { userId: 总管.id, customerId: c[2] } });
    await prisma.customerStar.create({ data: { userId: 总管.id, customerId: c[0] } });
    for (const sp of [{ star: "1" }, { star: "1", scope: "mine" }, { star: "1", keyword: "客" }, { star: "1", scope: "mine", keyword: "客" }] as Record<string, string>[]) {
      const p = await 打开(sp, 总管);
      expect([sp, 名们(p)]).toEqual([sp, ["客4", "客2", "客0"]]);
      expect(p.total).toBe(3);
    }
    const 全 = await 当(总管, () => 取全部客户ids({ star: "1", scope: "mine" }));
    // 这里的 总管 是 bizRole=admin（管理员，只读，lib/sync/dept-policy.ts 是只读角色们）：全选是给批量操作挑人的，无权转让的照旧全剔
    expect(全.ok && [全.ids, 全.只读 + 全.无权]).toEqual([[], 3]);
    // 系统管理员（director、不设线）能转：三位都全选得到，不受「我负责的」限
    const 系 = await 造人("xi", "director");
    忘掉企业版范围();
    for (const i of [0, 2, 4]) await 点亮(系, i);
    const 全2 = await 当(系, () => 取全部客户ids({ star: "1", scope: "mine" }));
    expect(全2.ok && [...全2.ids].sort()).toEqual([c[0], c[2], c[4]].sort());
  });
});

describe("只看星标和公海页同一套挡法", () => {
  // 项目模式下客户页 ?pool=1 会转去 /pool，这里直接按公海页签那份筛选条件取
  const 公海页 = () => 当(甲, async () => prisma.customer.findMany({ where: await 客户筛选条件({ pool: "1" }), select: { id: true } }));

  it("公海按业务线开着：别线公海客户整行不出（列表、关键词、全选、上下位、下一步）", async () => {
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: "内贸" } });
    const 外 = await 造人("wai", "sales");
    await prisma.entMember.update({ where: { userId: 外.id }, data: { line: "外贸" } });
    const k = await prisma.customer.create({ data: { name: "别线客", salesOwnerId: 外.id, phone: "13900000001", bizLine: "外贸", remark: "别线备注" } });
    await prisma.customerPool.create({ data: { customerId: k.id, reason: "手动" } });
    await prisma.customerStar.create({ data: { userId: 甲.id, customerId: k.id } });
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect((await 公海页()).map((r) => r.id)).not.toContain(k.id);
    for (const sp of [{ star: "1" }, { star: "1", keyword: "客" }, { star: "1", starTop: "1" }] as Record<string, string>[]) {
      expect([sp, 名们(await 打开(sp))]).toEqual([sp, ["客2", "客0"]]);
      expect([sp, (await 当(甲, async () => (await 客户列表取页(sp))!(1))).ids]).toEqual([sp, [c[2], c[0]]]);
      const 全 = await 当(甲, () => 取全部客户ids(sp));
      expect(全.ok && 全.ids).not.toContain(k.id);
    }
  });

  it("90 天回避期里自己放掉的客户不出；公海客户名、号码打码和公海页一致", async () => {
    await prisma.customer.update({ where: { id: c[0] }, data: { poolPrevOwnerId: 甲.id } });
    await prisma.customerPool.create({ data: { customerId: c[0], reason: "手动" } });
    await prisma.customer.update({ where: { id: c[2] }, data: { name: "13900000002" } });
    await prisma.customerPool.create({ data: { customerId: c[2], reason: "手动" } });
    忘掉企业版范围();
    const 池 = await 公海页();
    const 星 = (await 打开({ star: "1" })).rows;
    expect(池.map((r) => r.id)).toEqual([c[2]]);
    expect(星.map((r) => r.id)).toEqual([c[2]]);
    expect(星[0].name).toBe(公海名打码("13900000002", true));
    expect(星[0].name).not.toContain("13900000002");
    expect((星[0] as 行 & { phone: string }).phone).not.toContain("13700000002");
  });
});

describe("老收藏搬家遇到库忙", () => {
  it("客户页照常打开（按老收藏亮星）、记日志、点星不写；下次再搬", async () => {
    await prisma.customerStar.deleteMany({ where: { userId: 甲.id } });
    await setSetting(`favorites:${甲.id}`, [c[1], c[3]]);
    const 记 = vi.spyOn(console, "error").mockImplementation(() => {});
    // 真库挡写：插星这一句报错，整个搬家事务回滚
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "挡星" BEFORE INSERT ON "CustomerStar" BEGIN SELECT RAISE(ABORT, 'database is locked'); END`);
    try {
      expect((await 打开({})).rows.filter((r) => r.星).map((r) => r.name)).toEqual(["客3", "客1"]);
      expect(名们(await 打开({ star: "1" }))).toEqual(["客3", "客1"]);
      expect((await 当(甲, () => 切换收藏(c[1], false))).ok).toBe(false);
      expect(记).toHaveBeenCalled();
      expect(await prisma.customerStar.count({ where: { userId: 甲.id } })).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER "挡星"`);
      记.mockRestore();
    }
    expect(名们(await 打开({ star: "1" }))).toEqual(["客3", "客1"]);
    expect(await prisma.customerStar.count({ where: { userId: 甲.id, openMark: 1 } })).toBe(2);
  });
});

describe("下一步时间", () => {
  it("每行带本人点没点亮", async () => {
    await 点亮(甲, 1);
    expect((await 打开({})).rows.filter((r) => r.星).map((r) => r.name)).toEqual(["客2", "客1", "客0"]);
  });

  const 项目 = (i: number, data: { nextStepAt?: Date; nextStepText?: string; result?: string; deletedAt?: Date }) =>
    prisma.project.create({ data: { name: "项", customerId: c[i], ownerId: 甲.id, creatorId: 甲.id, ...data } });

  it("写了下一步、没填时间：带「有话」，记在写了的那个项目上；填了时间的、只有空格的不带", async () => {
    await 点亮(甲, 1); // 0、2 开头就点亮了
    await 项目(0, {});
    const 写了 = await 项目(0, { nextStepText: "寄样品" });
    await 项目(0, {});
    await 项目(1, { nextStepText: "寄样品", nextStepAt: 时(3) });
    await 项目(2, { nextStepText: "  " });
    const 按名 = Object.fromEntries((await 打开({ star: "1" })).rows.map((r) => [r.name, r.下一步]));
    expect(按名.客0).toMatchObject({ projectId: 写了.id, at: null, 有话: true });
    expect(按名.客1).not.toHaveProperty("有话");
    expect(按名.客2).toMatchObject({ at: null });
    expect(按名.客2).not.toHaveProperty("有话");
  });

  it("star=1 时给进行中项目最早一条；没填给空标记；没有进行中项目给不标；没选 star 不带这一格", async () => {
    await 点亮(甲, 1);
    await 项目(0, { nextStepAt: 时(20) });
    const 早 = await 项目(0, { nextStepAt: 时(10) });
    await 项目(0, {});
    await 项目(0, { nextStepAt: 时(1), result: "丢单" });
    const 空 = await 项目(2, {});
    await 项目(1, { nextStepAt: 时(2), result: "丢单" });
    const 按名 = Object.fromEntries((await 打开({ star: "1" })).rows.map((r) => [r.name, r.下一步]));
    expect(按名).toEqual({ 客0: { projectId: 早.id, at: 时(10).toISOString(), 墙钟: 下一步墙钟(时(10)), 能改: expect.any(Boolean) }, 客2: { projectId: 空.id, at: null, 墙钟: null, 能改: expect.any(Boolean) }, 客1: null });
    for (const sp of [{}, { starTop: "1" }] as Record<string, string>[]) expect((await 打开(sp)).rows.every((r) => !("下一步" in r))).toBe(true);
  });
});

describe("只看星标：写了下一步没填时间的排最前（T-1495）", () => {
  const 建项目 = (i: number, data: { nextStepText?: string; nextStepAt?: Date; result?: string; deletedAt?: Date; pooledAt?: Date } = {}) =>
    prisma.project.create({ data: { name: "项", customerId: c[i], ownerId: 甲.id, creatorId: 甲.id, ...data } });
  const 补客户 = async (到: number) => {
    for (let i = c.length; i < 到; i++) c.push((await prisma.customer.create({ data: { name: `客${i}`, salesOwnerId: 甲.id, phone: `137${String(i).padStart(8, "0")}`, createdAt: 时(i) } })).id);
  };
  const 全点亮 = async (谁: 人) => {
    await prisma.customerStar.deleteMany({ where: { userId: 谁.id } });
    for (let i = 0; i < c.length; i++) await 点亮(谁, i);
  };
  const 取页 = (sp: Record<string, string>, 页 = 1, 谁: 人 = 甲) => 当(谁, async () => (await 客户列表取页(sp))!(页));
  const 默认 = ["客9", "客8", "客7", "客6", "客5", "客4", "客3", "客2", "客1", "客0"];
  const 排前后 = ["客9", "客5", "客0", "客8", "客7", "客6", "客4", "客3", "客2", "客1"];
  const 造情况 = async () => {
    await 补客户(10);
    await 建项目(0, { nextStepText: "回访" });
    await 建项目(1, { nextStepText: "回访", nextStepAt: 时(20) });
    await 建项目(2, { nextStepText: " \u3000\n " });
    await 建项目(3, { nextStepText: "回访" });
    await 建项目(3, { nextStepAt: 时(20) });
    await 建项目(4);
    await 建项目(5, { nextStepText: "回访" });
    await 建项目(5);
    await 建项目(6, { nextStepText: "回访", result: "丢单" });
    await 建项目(7, { nextStepText: "回访", deletedAt: 时(1) });
    await 建项目(8, { nextStepText: "回访", pooledAt: 时(1) });
    await 建项目(9, { nextStepText: "回访" });
    await 建项目(9, { nextStepAt: 时(20), result: "丢单" });
  };
  const 查 = async (sp: Record<string, string>, 序: string[], 谁: 人 = 甲) => {
    const p = await 打开(sp, 谁);
    expect([sp, 名们(p)]).toEqual([sp, 序]);
    expect(p.total).toBe(序.length);
    expect([sp, (await 取页(sp, 1, 谁)).ids]).toEqual([sp, p.rows.map((r) => r.id)]);
  };

  it("排前的只认进行中、我能看的项目；两段内部照默认次序；关键词、总数、上下位一致", async () => {
    await 造情况();
    await 全点亮(甲);
    await 查({ star: "1" }, 排前后);
    await 查({ star: "1", keyword: "客" }, 排前后);
  });

  it("没星标、选了排序、星标排前：次序不变；导出次序不变", async () => {
    await 造情况();
    await 全点亮(甲);
    await 查({}, 默认);
    await 查({ starTop: "1" }, 默认);
    await 查({ star: "1", starTop: "1" }, 默认);
    await 查({ star: "1", sort: "created-desc" }, 默认);
    await 查({ star: "1", sort: "created-asc" }, [...默认].reverse());
    for (const sort of ["amount-desc", "node-asc", "in-desc"]) {
      const p = await 打开({ star: "1", sort });
      expect([sort, 名们(p)]).toEqual([sort, 名们(await 打开({ sort }))]);
      expect((await 取页({ star: "1", sort })).ids).toEqual(p.rows.map((r) => r.id));
    }
    const 总 = await 造人("zong", "director");
    忘掉企业版范围();
    await 全点亮(总);
    const 导 = await 当(总, () => 导出客户({ star: "1" }));
    expect(导.ok ? 导.rows.map((r) => r.name) : 导).toEqual(默认);
  });

  it("按人：看得到项目的才排前；看不到的照默认；切换视图次序同样", async () => {
    await 造情况();
    const 总 = await 造人("zong", "director");
    const 管 = await 造人("guan", "sales_mgr");
    const 教 = await 造人("jiao", "coach");
    const 乙 = await 造人("yi", "sales");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 管.id } }); // 甲是「管」的下属，管看得到
    忘掉企业版范围();
    for (const u of [甲, 总, 管, 教, 乙]) await 全点亮(u);
    await 查({ star: "1" }, 排前后, 总);
    await 查({ star: "1" }, [], 乙); // 别的销售看不到甲的客户，点过星也不出
    for (const u of [管, 教]) {
      const 行们 = (await 打开({ star: "1" }, u)).rows;
      expect(行们.length, u.name).toBe(10);
      // 这一行带得出下一步 = 这人看得到它的项目，和排前同一口径
      const 前 = ["客9", "客5", "客0"].filter((n) => 行们.find((r) => r.name === n)?.下一步);
      await 查({ star: "1" }, [...前, ...默认.filter((n) => !前.includes(n))], u);
    }
    mocks.视图中 = true;
    await 查({ star: "1" }, 排前后);
  });

  it("跨页：第一段排完才到第二段，页码越界钳到末页", async () => {
    await 补客户(25);
    // 单数号的 12 位缺时间
    for (let i = 1; i < 25; i += 2) await 建项目(i, { nextStepText: "回访" });
    await 全点亮(甲);
    const 全 = Array.from({ length: 25 }, (_, i) => 24 - i);
    const 序 = [...全.filter((i) => i % 2), ...全.filter((i) => !(i % 2))];
    for (const [页, 实页] of [[1, 1], [2, 2], [3, 3], [9, 3]]) {
      const sp = { star: "1", pageSize: "10", page: String(页) };
      const 期 = 序.slice((实页 - 1) * 10, 实页 * 10);
      const p = await 打开(sp);
      expect([页, 名们(p)]).toEqual([页, 期.map((i) => `客${i}`)]);
      expect(p.total).toBe(25);
      const 取 = await 取页(sp, 页);
      expect([页, 取.ids, 取.page, 取.还有下页]).toEqual([页, 期.map((i) => c[i]), 实页, 实页 < 3]);
    }
  });
});
