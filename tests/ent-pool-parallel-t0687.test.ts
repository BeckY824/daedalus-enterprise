/**
 * T-0687 公海页提速（修法 A）：互不依赖的几步同时起，查询条数、SQL、读到的数都不变。
 *   - 候选段（读公海页_库里分页）：骨架后半截（取项目公海候选 / 项目行）与 别线切分 / 属性名单 / 排掉 / 历史隐藏 同时起；
 *     两种自动回收会写库，所以「同时起」从回收跑完之后算（骨架里的 回收后 回调），不是从函数一开始
 *   - 计数段（拆开数分组带隐）：回避的人那两条「排掉」和第一批三条同时起
 *   - 并行用「卡住一条、看另一条有没有已经发出」断言，不靠墙钟；
 *     结果和改前写法（tests/helpers/unified-pool-old.ts）逐字段相等；库里的查询条数固定（改前量出来的数）
 * 数据自己造（销售 / 销售管理 / 市场管理），不挂别的用例的种子
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 市场成员key } from "@/lib/enterprise/market";
import { 无负责人占位邮箱, 自动理由 } from "@/lib/pool";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 旧读公海页 } from "./helpers/unified-pool-old";

type 人 = { id: string; name: string; role: string };

// 固定的「现在」和造数时刻：全用相对这个基点的偏移，不写日历日期（红线 3）
const 基点 = 1_600_000_000_000;
const 时刻 = (i: number) => new Date(基点 + i * 60_000);

let 销售: 人, 销管: 人, 市场管理: 人, 同事: 人, 占位: 人;

async function 造人(key: string, 业务?: { bizRole: string; line?: string; managerId?: string }, 补: { email?: string; active?: boolean } = {}): Promise<人> {
  const u = await raw.user.create({ data: { email: 补.email ?? `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: 补.active ?? true } });
  if (业务) await raw.entMember.create({ data: { userId: u.id, ...业务 } });
  return { id: u.id, name: key, role: "SALES" };
}

const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 去隐藏数 = <T extends object>(r: T): Omit<T, "隐藏历史数"> => { const { 隐藏历史数: _隐, ...余 } = r as T & { 隐藏历史数?: number }; return 余; };
const 新 = (u: 人, sp = {}, page = 1, pageSize = 20) => { 当(u); return 以谁的身份(u.id, () => 读公海页(u, sp, page, pageSize)); };
const 旧 = (u: 人, sp = {}, page = 1, pageSize = 20) => { 当(u); return 以谁的身份(u.id, () => 旧读公海页(u, sp, page, pageSize)); };

const 客户几位 = 24;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(基点 + 10 * 86400000));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("CRM_READ_POOL", "0");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  销管 = await 造人("mgr", { bizRole: "sales_mgr" });
  销售 = await 造人("sales", { bizRole: "sales", managerId: 销管.id });
  同事 = await 造人("peer", { bizRole: "sales", line: "外贸" });
  市场管理 = await 造人("market", { bizRole: "marketing_mgr" });
  await prisma.setting.create({ data: { key: 市场成员key, value: JSON.stringify([市场管理.id]) } });
  占位 = await 造人("placeholder", undefined, { email: 无负责人占位邮箱, active: false });
  // 公海客户：负责人清成占位，原负责人只在放回留痕里（销售 / 销管 / 市场管理各放走几位 → 各自有「排掉」）；名下项目分线索 / 商机 / 订单
  const 原们 = [销售, 销管, 市场管理, 同事];
  const 阶段们 = [["线索", null], ["商机", null], ["订单", null], ["商机", "丢单"]] as const;
  for (let i = 0; i < 客户几位; i++) {
    const id = `c${String(i).padStart(3, "0")}`;
    const 原 = 原们[i % 原们.length];
    await raw.customer.create({
      data: { id, name: i % 3 === 0 ? `Alpha 客户${i}` : `客户${i}`, phone: i % 5 === 0 ? "" : `13${String(i).padStart(9, "0")}`, salesOwnerId: 占位.id, channelId: null, lastFollowAt: i % 4 === 0 ? null : 时刻(1000 + i), createdAt: 时刻(i), poolReturns: i % 3 },
    });
    await raw.customerPool.create({ data: { customerId: id, userId: null, reason: 自动理由(30), at: 时刻(2000 + i) } });
    await raw.customerOwnerLog.create({ data: { customerId: id, fromOwnerId: 原.id, toOwnerId: 占位.id, userId: 原.id, kind: "pool-release", at: 时刻(100 + i) } });
    if (i % 2 === 0) {
      const [phase, result] = 阶段们[(i / 2) % 阶段们.length];
      await raw.project.create({
        data: { id: `${id}-p0`, name: `项目${i}`, customerId: id, ownerId: 原.id, creatorId: 原.id, phase, node: phase === "线索" ? "线索验证" : phase === "商机" ? "明确需求" : "签订合同", result, createdAt: 时刻(300 + i) },
      });
    }
  }
  // 项目公海里、客户不在客户公海的几个项目
  for (let i = 0; i < 4; i++) {
    const 原 = 原们[i % 原们.length];
    await raw.customer.create({ data: { id: `xc${i}`, name: `老客户${i}`, phone: `15${String(i).padStart(9, "0")}`, salesOwnerId: 原.id, channelId: null, lastFollowAt: 时刻(1000 + i) } });
    await raw.project.create({
      data: { id: `xp${i}`, name: `公海项目${i}`, customerId: `xc${i}`, ownerId: "", creatorId: 原.id, phase: i % 2 ? "商机" : "线索", node: i % 2 ? "明确需求" : "线索验证", result: null, pooledAt: 时刻(2500 + i), createdAt: 时刻(40 + i) },
    });
  }
  await 回填放回人列(raw);
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

/** 库里发出的 SQL 条数（引擎层，Prisma 方法和手写 SQL 都算） */
async function 量条数<T>(fn: () => Promise<T>): Promise<{ 值: T; 次: number }> {
  const 引擎 = (raw as unknown as { _engine: { request: (...a: unknown[]) => Promise<unknown> } })._engine;
  const 原 = 引擎.request;
  let 次 = 0;
  引擎.request = async function (this: unknown, ...a: unknown[]) { 次++; return 原.apply(this, a); };
  try { return { 值: await fn(), 次 }; } finally { 引擎.request = 原; }
}

type 起 = { sql: string; 值: unknown[] };
const 是大计数 = (q: 起) => q.sql.includes('AS "隐"');
// 排掉那句的参数里有一份「回避的人名单」：销售自己放走的那几位（造数里 i % 4 === 0），不是商机 / 订单名单
const 销售放走的 = () => JSON.stringify(Array.from({ length: 客户几位 }, (_, i) => i).filter((i) => i % 4 === 0).map((i) => `c${String(i).padStart(3, "0")}`));
const 是排掉 = (q: 起) => /COUNT\(\*\) AS n/.test(q.sql) && q.值.some((v) => typeof v === "string" && v.startsWith("[") && JSON.stringify((JSON.parse(v) as string[]).slice().sort()) === 销售放走的());
const 是名单 = (q: 起) => q.sql.includes("HAVING 位 >= 1");
const 是项目公海候选 = (q: 起) => q.sql.includes("Project_hide_cover_idx") && q.sql.includes("NOT EXISTS");

/** 卡住「门」认出的那条 SQL（放行前不回），其余照常；记下每条发出的 SQL */
function 装探(门: (q: 起) => boolean) {
  const 起们: 起[] = [];
  let 放!: () => void;
  const 放行 = new Promise<void>((r) => { 放 = r; });
  let 到门!: () => void;
  const 到 = new Promise<void>((r) => { 到门 = r; });
  const 包 = (obj: object) => {
    const o = obj as { $queryRawUnsafe: (...a: unknown[]) => Promise<unknown> };
    const 原 = o.$queryRawUnsafe.bind(o);
    return vi.spyOn(o, "$queryRawUnsafe").mockImplementation((async (sql: unknown, ...值: unknown[]) => {
      const q = { sql: String(sql), 值 };
      起们.push(q);
      if (门(q)) { 到门(); await 放行; }
      return 原(sql, ...值);
    }) as never);
  };
  const spies = [包(prisma)];
  return { 起们, 到, 放, 还原: () => spies.forEach((s) => s.mockRestore()) };
}
const 让出几轮 = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r)); };

const 三个身份 = () => [["销售", 销售], ["销售管理", 销管], ["市场管理", 市场管理]] as const;

describe("T-0687 公海页同时起：结果和改前写法逐字段相等", () => {
  it("造的数据：三个身份都有排掉的人、商机 / 订单名单、项目行", async () => {
    for (const [名, u] of 三个身份()) {
      const r = await 旧(u, {}, 1, 1000);
      expect([名, r.行.some((x) => x.种 === "客户"), r.行.some((x) => x.种 === "项目")]).toEqual([名, true, true]);
    }
    const 全 = await 旧(销管, {}, 1, 1000);
    expect(全.属性数.商机池 + 全.属性数.订单池).toBeGreaterThan(0);
    // 回避：自己放走的客户看不到，所以各人看到的比总数少
    const 管理看 = await 以谁的身份(销售.id, async () => (await raw.customerPool.count()));
    expect((await 旧(销售, {}, 1, 1000)).行.filter((x) => x.种 === "客户").length).toBeLessThan(管理看);
  });
  it("销售 / 销售管理 / 市场管理 × 几种筛选 × 两页：整个返回值和改前写法一样", async () => {
    const 筛们 = [{}, { keyword: "alpha" }, { 属性: "商机池" }, { 快捷: "有号码" }] as const;
    for (const [名, u] of 三个身份()) {
      for (const sp of 筛们) {
        for (const page of [1, 2]) {
          const 得 = await 新(u, sp as never, page, 5);
          const 应 = await 旧(u, sp as never, page, 5);
          expect(去隐藏数(得 as never), `${名} ${JSON.stringify(sp)} 第 ${page} 页`).toEqual(应);
        }
      }
    }
  }, 120_000);
});

describe("T-0687 同时起：并行（卡住一条，看另一条有没有已经发出）", () => {
  it("候选段：卡住项目公海候选（骨架里的一句），属性名单、排掉那句查询已经发出，不等骨架（改前串行：骨架完了才起）", async () => {
    const 探 = 装探(是项目公海候选);
    try {
      const p = 新(销售);
      await 探.到;
      await 让出几轮();
      expect(探.起们.filter(是名单).length, "名单那句已发出").toBeGreaterThan(0);
      探.放();
      const r = await p;
      expect(去隐藏数(r as never)).toEqual(await 旧(销售));
    } finally { 探.放(); 探.还原(); }
  }, 60_000);
  it("计数段：卡住大分组计数（第一批的一条），回避的人那两条排掉已经发出（改前要等第一批数完才发）", async () => {
    // 默认隐藏要生效，库里得有带标记的项目（没有就走不带隐的那条路）：标一位客户的项目
    await raw.project.updateMany({ where: { id: "c000-p0" }, data: { historyHideAt: 时刻(5000) } });
    忘掉企业版范围();
    const 探 = 装探(是大计数);
    try {
      const p = 新(销售);
      await 探.到;
      await 让出几轮();
      expect(探.起们.filter(是排掉).length, "排掉两条已发出").toBe(2);
      探.放();
      await p;
    } finally { 探.放(); 探.还原(); await raw.project.updateMany({ where: { id: "c000-p0" }, data: { historyHideAt: null } }); }
  }, 60_000);
});

describe("T-0687 查询条数不变", () => {
  // 数字是改前（ent/main bac42bda）同一份造数、同一次调用（预热一次后第二次）量出来的；同时起只换了发出的顺序，不增不减
  const 量三个 = async () => {
    const 得: Record<string, number> = {};
    for (const [名, u] of 三个身份()) {
      await 新(u); // 预热（第一次会多读一些设置缓存）
      得[名] = (await 量条数(() => 新(u))).次;
    }
    return 得;
  };
  it("三个身份各读一页（没有历史隐藏标记）：库里的查询条数等于改前", async () => {
    expect(await 量三个()).toEqual({ 销售: 26, 销售管理: 26, 市场管理: 26 });
  }, 60_000);
  it("库里有历史隐藏标记（默认隐藏生效，走带隐那条）：库里的查询条数等于改前", async () => {
    await raw.project.updateMany({ where: { id: "c000-p0" }, data: { historyHideAt: 时刻(5000) } });
    try { expect(await 量三个()).toEqual({ 销售: 28, 销售管理: 28, 市场管理: 28 }); }
    finally { await raw.project.updateMany({ where: { id: "c000-p0" }, data: { historyHideAt: null } }); }
  }, 60_000);
});
