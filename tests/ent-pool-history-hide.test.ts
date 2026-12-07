/**
 * E-679：公海页默认隐藏历史导入的客户（Project.historyHideAt）。
 * 客户被隐藏 = 在公海、名下没删的项目至少 1 个带标记、全部项目都满足「pooledAt <= historyHideAt 且客户 lastFollowAt 空或 <= historyHideAt」。
 * 默认隐藏（页签数、快捷数、总数、翻页都按隐藏后算），hist=1 全列；带不带关键词都一样（E-829）；开关旁的「不含已隐藏的 N 位」现算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
  sql记录: null as string[] | null,
}));
vi.mock("@/lib/enterprise/unified-pool-sql", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/enterprise/unified-pool-sql")>();
  const wrap = <A extends unknown[]>(fn: (...a: A) => { sql: string; 值: unknown[] }) =>
    (...a: A) => {
      const r = fn(...a);
      mocks.sql记录?.push(r.sql);
      return r;
    };
  return {
    ...real,
    分组数SQL: wrap(real.分组数SQL),
    按快捷分组数SQL: wrap(real.按快捷分组数SQL),
    按快捷分组数含隐SQL: wrap(real.按快捷分组数含隐SQL),
    非线索分组数SQL: wrap(real.非线索分组数SQL),
    排掉分组数SQL: wrap(real.排掉分组数SQL),
    取一段SQL: wrap(real.取一段SQL),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读公海页, 公海页能搜到几位 } from "@/lib/enterprise/unified-pool-db";
import { 公海查重链接 } from "@/lib/customer-no";
import { 不含已隐藏句 } from "@/lib/enterprise/history-hide-text";
import { 测试里开公海分组缓存, 记一次写库 } from "@/lib/enterprise/pool-count-cache";
import { 清历史隐藏标记, 隐藏历史客户条件 } from "@/lib/enterprise/history-hide";
import { 被隐藏SQL, 被隐藏逐位SQL } from "@/lib/enterprise/unified-pool-sql";
import { 读公海页筛 } from "@/app/(app)/pool/filters";

const 前 = new Date("2026-11-14T00:00:00Z"); // 历史导入时刻（入池、最后跟进都在它之前）
const 标 = new Date("2026-12-10T00:00:00Z"); // historyHideAt
const 后 = new Date("2026-12-12T00:00:00Z");
let 老板: { id: string; name: string; role: string };
let 序 = 0;

async function 公海客户(补: { lastFollowAt?: Date | null; name?: string } = {}) {
  序++;
  const id = (await prisma.customer.create({ data: { name: 补.name ?? `客户${序}`, phone: "", salesOwnerId: 老板.id, lastFollowAt: 补.lastFollowAt === undefined ? 前 : 补.lastFollowAt } })).id;
  await raw.customerPool.create({ data: { customerId: id, userId: null, reason: "手动", at: 前 } });
  return id;
}
async function 项目(customerId: string, 补: Record<string, unknown> = {}) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 老板.id, creatorId: 老板.id, pooledAt: 前, historyHideAt: 标, ...补 } })).id;
}
const 读 = async (sp: Record<string, string> = {}, 页大 = 50) => (await 读公海页(老板, sp, 1, 页大, undefined, {})) as Awaited<ReturnType<typeof 读公海页>> & { 隐藏历史数: number };
const 客户们 = (页: Awaited<ReturnType<typeof 读>>) => 页.行.map((r) => r.customerId).sort();

beforeEach(async () => {
  // E-978 冷却按进公海时刻算：固定「现在」= 后（12-12）再过 1 天，离入池时刻（前）远小于 90 天，别随真实时间滑出
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(后.getTime() + 86400000));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  老板 = { id: u.id, name: u.name, role: "ADMIN" };
  mocks.user = { ...mocks.user, id: u.id };
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
});
afterEach(() => {
  vi.useRealTimers();
  测试里开公海分组缓存(false);
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("隐藏判定", () => {
  it("全项目都带标记、入池和最后跟进都不晚于标记 → 隐藏；hist=1 全列；数、页签数、总数跟着", async () => {
    const 隐 = await 公海客户(); await 项目(隐);
    const 隐二 = await 公海客户({ lastFollowAt: null }); await 项目(隐二); await 项目(隐二);
    const 平 = await 公海客户(); await 项目(平, { historyHideAt: null });
    const 默认 = await 读();
    expect(客户们(默认)).toEqual([平]);
    expect(默认.总数).toBe(1);
    expect(默认.属性数.全部).toBe(1);
    expect(默认.隐藏历史数).toBe(2);
    const 全 = await 读({ 显示历史导入: "1" });
    expect(客户们(全)).toEqual([隐, 隐二, 平].sort());
    expect(全.总数).toBe(3);
    expect(全.隐藏历史数).toBe(0);
  });

  it("没标记的项目 / 0 项目的客户不隐藏；有一个项目没标记就整位显示", async () => {
    const 零 = await 公海客户();
    const 混 = await 公海客户(); await 项目(混); await 项目(混, { historyHideAt: null });
    expect(客户们(await 读())).toEqual([零, 混].sort());
  });

  it("再进公海（pooledAt 晚于标记）、领走（pooledAt 空）、最后跟进晚于标记 → 显示", async () => {
    const 再进 = await 公海客户(); await 项目(再进, { pooledAt: 后 });
    const 领走 = await 公海客户(); await 项目(领走, { pooledAt: null });
    const 跟进 = await 公海客户({ lastFollowAt: 后 }); await 项目(跟进);
    const 边界 = await 公海客户({ lastFollowAt: 标 }); await 项目(边界, { pooledAt: 标 });
    const 默认 = await 读();
    expect(客户们(默认)).toEqual([再进, 领走, 跟进].sort());
    expect(默认.隐藏历史数).toBe(1); // 边界：等于标记的算「没动过」，仍隐藏
    expect(客户们(await 读({ 显示历史导入: "1" }))).toEqual([再进, 领走, 跟进, 边界].sort());
  });

  it("回收站里的项目不算：只剩已删项目的客户当 0 项目，不隐藏；隐藏项目 + 已删的新项目仍隐藏", async () => {
    const 只剩已删 = await 公海客户(); await 项目(只剩已删, { deletedAt: 前 });
    const 另 = await 公海客户(); await 项目(另); await 项目(另, { historyHideAt: null, pooledAt: null, deletedAt: 前 });
    expect(客户们(await 读())).toEqual([只剩已删]);
  });

  it("关键词 × 开关四种组合（E-829）：带词默认也不出隐藏批，开关开才出；N = 这个词下藏掉的", async () => {
    const 隐 = await 公海客户({ name: "某某公司甲" }); await 项目(隐);
    const 隐二 = await 公海客户({ name: "某某公司乙", lastFollowAt: null }); await 项目(隐二);
    const 平 = await 公海客户({ name: "某某公司丙" }); await 项目(平, { historyHideAt: null });
    const 旁 = await 公海客户({ name: "别家" }); await 项目(旁);
    // 无词 × 关
    const a = await 读();
    expect([客户们(a), a.总数, a.隐藏历史数]).toEqual([[平], 1, 3]);
    // 无词 × 开
    const b = await 读({ 显示历史导入: "1" });
    expect([客户们(b), b.总数, b.隐藏历史数]).toEqual([[隐, 隐二, 平, 旁].sort(), 4, 0]);
    // 有词 × 关：藏掉的是这个词下的 2 位，不是全部 3 位
    const c = await 读({ keyword: "某某" });
    expect([客户们(c), c.总数, c.属性数.全部, c.隐藏历史数]).toEqual([[平], 1, 1, 2]);
    // 有词 × 开
    const d = await 读({ keyword: "某某", 显示历史导入: "1" });
    expect([客户们(d), d.总数, d.隐藏历史数]).toEqual([[隐, 隐二, 平].sort(), 3, 0]);
    // 词对着被隐藏的那位：默认搜不到，只报 N
    const e = await 读({ keyword: "公司甲" });
    expect([客户们(e), e.总数, e.隐藏历史数]).toEqual([[], 0, 1]);
    // 短词（走逐位 GLOB 那条路，不走三字索引）同样
    const f = await 读({ keyword: "甲" });
    expect([客户们(f), f.隐藏历史数]).toEqual([[], 1]);
  });

  it("查重链接直达（E-829 审后）：隐藏批客户用 /pool?keyword=NO.xxx&hist=1 打开能在行里看到，不带 hist 看不到；链接本身带 hist=1", async () => {
    const 隐 = await 公海客户({ name: "某某公司甲" }); await 项目(隐);
    await raw.customer.update({ where: { id: 隐 }, data: { customerNo: 12 } });
    const 平 = await 公海客户({ name: "某某公司丙" }); await 项目(平, { historyHideAt: null });
    expect(公海查重链接({ customerNo: 12, name: "某某公司甲" })).toBe("/pool?keyword=NO.00012&hist=1");
    expect(公海查重链接({ name: "某某公司甲" })).toBe(`/pool?keyword=${encodeURIComponent("某某公司甲")}&hist=1`);
    expect(公海查重链接({})).toBeUndefined();
    const 链 = new URL(公海查重链接({ customerNo: 12 })!, "http://x");
    const 筛 = 读公海页筛(Object.fromEntries(链.searchParams));
    expect(筛.hist).toBe("1");
    const 带 = await 读({ keyword: 筛.keyword!, 显示历史导入: 筛.hist });
    expect(客户们(带)).toEqual([隐]);
    const 不带 = await 读({ keyword: 筛.keyword! });
    expect([客户们(不带), 不带.隐藏历史数]).toEqual([[], 1]);
  });

  it("原负责人回避的客户同在隐藏批：带词时「不含已隐藏的 N 位」不算这位（E-829 审后）", async () => {
    const 乙 = await prisma.user.create({ data: { email: "yi", name: "销售乙", title: "", role: "MEMBER", password: "x" } });
    await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
    const 避 = await 公海客户({ name: "某某公司甲" }); await 项目(避);
    await raw.projectNodeLog.create({ data: { projectId: (await raw.project.findFirstOrThrow({ where: { customerId: 避 } })).id, userId: 乙.id, kind: "pool-release", fromOwnerId: 乙.id, toPhase: "线索", toNode: "线索" } });
    await raw.customer.update({ where: { id: 避 }, data: { salesOwnerId: 乙.id, poolPrevOwnerId: 乙.id } }); // 回避只认列（E-417 包 2）
    await raw.project.updateMany({ where: { customerId: 避 }, data: { poolPrevOwnerId: 乙.id } });
    const 他 = await 公海客户({ name: "某某公司乙" }); await 项目(他);
    忘掉企业版范围();
    const 我 = { id: 乙.id, name: 乙.name, role: "MEMBER" };
    mocks.user = { ...mocks.user, id: 乙.id, name: 乙.name, role: "MEMBER" };
    const 页 = (await 以谁的身份(乙.id, async () => 读公海页(我, { keyword: "某某" }, 1, 50, undefined, {}))) as Awaited<ReturnType<typeof 读>>;
    expect(页.总数).toBe(0);
    expect(页.隐藏历史数).toBe(1);
  });

  it("客户页「公海里有 N 位匹配」取同一个查询：不含隐藏批，另给被藏掉的 N（E-829）", async () => {
    const 隐 = await 公海客户({ name: "某某公司甲" }); await 项目(隐);
    const 平 = await 公海客户({ name: "某某公司丙" }); await 项目(平, { historyHideAt: null });
    expect(await 公海页能搜到几位(老板, "某某")).toEqual({ 总数: 1, 隐藏数: 1 });
    expect(await 公海页能搜到几位(老板, "公司甲")).toEqual({ 总数: 0, 隐藏数: 1 });
    expect(await 公海页能搜到几位(老板, "不存在")).toEqual({ 总数: 0, 隐藏数: 0 });
  });

  it("全站只有一种说法：不含已隐藏句（N=0 不出）", () => {
    expect(不含已隐藏句(3)).toBe("不含已隐藏的 3 位");
    expect(不含已隐藏句(12345, (n) => n.toLocaleString("zh-CN"))).toBe("不含已隐藏的 12,345 位");
    expect([0, undefined, null, -1, NaN].map((n) => 不含已隐藏句(n as number))).toEqual(["", "", "", "", ""]);
  });

  it("补一条跟进后（清标记帮手）显示；快捷数、翻页总数一致", async () => {
    const a = await 公海客户(); await 项目(a);
    const b = await 公海客户(); await 项目(b);
    const c = await 公海客户(); await 项目(c, { historyHideAt: null });
    expect((await 读({}, 10)).总数).toBe(1);
    expect((await 读({}, 10)).属性数.线索池).toBe(1);
    await 清历史隐藏标记(raw, a);
    const 后页 = await 读({}, 10);
    expect(客户们(后页)).toEqual([a, c].sort());
    expect(后页.总数).toBe(2);
    expect(后页.隐藏历史数).toBe(1);
  });

  it("来源 / 属性筛选下，N 是同一套筛选下藏的", async () => {
    const ch = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板.id } });
    const a = await 公海客户(); await raw.customer.update({ where: { id: a }, data: { channelId: ch.id } }); await 项目(a);
    const b = await 公海客户(); await 项目(b);
    expect((await 读({ 来源: ch.id })).隐藏历史数).toBe(1);
    expect((await 读()).隐藏历史数).toBe(2);
  });
});

describe("被隐藏的两种写法（整集 / 逐位）口径一样", () => {
  it("各种组合下两种写法挑出同一批客户，且就是预期的那几位", async () => {
    const 隐 = await 公海客户(); await 项目(隐);
    const 混 = await 公海客户(); await 项目(混); await 项目(混, { historyHideAt: null });
    const 再入 = await 公海客户(); await 项目(再入, { pooledAt: 后 });
    const 领走 = await 公海客户(); await 项目(领走, { pooledAt: null });
    const 跟进晚 = await 公海客户({ lastFollowAt: 后 }); await 项目(跟进晚);
    const 零 = await 公海客户();
    const 只剩已删 = await 公海客户(); await 项目(只剩已删, { deletedAt: 后 });
    const 隐加已删 = await 公海客户(); await 项目(隐加已删); await 项目(隐加已删, { historyHideAt: null, deletedAt: 后 });
    const 取 = async (条件: string) => (await raw.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id AS id FROM "Customer" c WHERE ${条件}`)).map((r) => r.id).sort();
    const 整集 = await 取(被隐藏SQL);
    expect(整集).toEqual([隐, 隐加已删].sort());
    expect(await 取(被隐藏逐位SQL)).toEqual(整集);
    void 混; void 再入; void 领走; void 跟进晚; void 零; void 只剩已删;
  });
});

describe("缓存：开关不同的两个人同一时刻看到不同的数", () => {
  it("缓存开着，先看默认再看 hist=1，数不串", async () => {
    测试里开公海分组缓存(true);
    const 隐 = await 公海客户(); await 项目(隐);
    const 平 = await 公海客户(); await 项目(平, { historyHideAt: null });
    const 默认 = await 读();
    const 全 = await 读({ 显示历史导入: "1" });
    const 默认二 = await 读();
    expect([默认.总数, 全.总数, 默认二.总数]).toEqual([1, 2, 1]);
    expect([默认.隐藏历史数, 全.隐藏历史数]).toEqual([1, 0]);
  });
});

describe("地址栏 hist 读成筛选（filters.ts），翻页重拼不丢", () => {
  it("hist=1 留着，别的值当没开", () => {
    expect(读公海页筛({ hist: "1" }).hist).toBe("1");
    expect(读公海页筛({ hist: "0" }).hist).toBe("");
    expect(读公海页筛({}).hist).toBe("");
  });
});

describe("库里没标记时不拼隐藏 SQL；写入标记且缓存失效后拼入隐藏条件并过滤", () => {
  it("无 historyHideAt 标记时不拼 historyHideAt 条件；写入标记并清缓存后正常过滤", async () => {
    测试里开公海分组缓存(true);
    const 平 = await 公海客户(); await 项目(平, { historyHideAt: null });

    const sql记录: string[] = [];
    mocks.sql记录 = sql记录;
    try {
      const 无标页 = await 读();
      expect(客户们(无标页)).toEqual([平]);
      expect(无标页.隐藏历史数).toBe(0);
      expect(sql记录.length).toBeGreaterThan(0);
      expect(sql记录.filter((s) => s.includes("historyHideAt"))).toEqual([]);
      expect(await 隐藏历史客户条件()).toBeNull();

      // 底层写入标记（模拟外部写入脚本不走 prisma 写库钩子）：缓存命中期间暂不拼隐藏 SQL，缓存失效后拼入并过滤
      // 先创建好客户再记录时间/写标记，避免 公海客户() 里的 prisma 写触发 记一次写库()
      const 隐 = await 公海客户();
      sql记录.length = 0;
      await 读(); // 刷新缓存为有 2 位正常客户、仍无 historyHideAt
      await 项目(隐); // 底层 raw 写入 historyHideAt，不经过 prisma 写库钩子
      sql记录.length = 0;
      await 读();
      expect(sql记录.some((s) => s.includes("historyHideAt"))).toBe(false);

      sql记录.length = 0;
      记一次写库(); // 缓存失效（或 3 秒过期）

      const 有标页 = await 读();
      expect(客户们(有标页)).toEqual([平]);
      expect(有标页.隐藏历史数).toBe(1);
      expect(sql记录.some((s) => s.includes("historyHideAt"))).toBe(true);
      expect(await 隐藏历史客户条件()).not.toBeNull();
    } finally {
      mocks.sql记录 = null;
    }
  });
});
