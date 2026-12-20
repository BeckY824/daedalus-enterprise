/**
 * 公海列表页按业务线收住（1212A-64，E-1241-回 一选 A / E-1238-回 三.3）：
 * 「公海按业务线」开着、限线的人看公海列表，别线 / 暂不分配的行服务端只给编号、名字，排在本线之后、按名字固定顺序；
 * 用了字段筛选 / 快捷 / 字段排序别线整段不出，只按名字搜照出名字；翻页不重不漏；开关关着（和不限线的人）输出逐字不变。
 * 不写死日历日期：入池时间都用库默认的现在，期望值跟着输入算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 读公海页, 读公海页先出行, 别线切分of } from "@/lib/enterprise/unified-pool-db";
import { 别线公海客户们 } from "@/lib/enterprise/pool-line-view";
import { 非别线SQL, 取别线一段SQL, 别线数SQL, type 客户行筛 } from "@/lib/enterprise/unified-pool-sql";
import { 权限组织 } from "@/lib/enterprise/org";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 内贸销管: 人, 外贸条线: 人, 内贸销售: 人, 外贸销售: 人, 没线销售: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 设开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };

let 序号 = 0;
/** 公海客户：标签 / 放的人 / 项目 / 组员 / 跟进都可配。名字 = 前缀 + 序号（按名字排序可预期） */
const 公海客户 = async (o: { 名?: string; 标签?: string | null; 放的人?: 人 | null; 进组?: 人; 来源?: boolean; 跟进?: boolean } = {}) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({
    data: { name: o.名 ?? `公海客户${String(序号).padStart(3, "0")}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: o.标签 ?? null, ...(o.跟进 ? { lastFollowAt: new Date() } : {}) },
  });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: o.放的人?.id ?? null } });
  if (o.放的人) await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: o.放的人.id, fromOwnerId: o.放的人.id, toOwnerId: 占位, kind: "pool-release", at: new Date(Date.now() - 100 * 86400_000) } });
  if (o.进组) {
    const p = await prisma.project.create({ data: { name: `项目${序号}`, customerId: c.id, ownerId: "", creatorId: 占位 } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: o.进组.id, inviteStatus: "JOINED" } });
  }
  return c;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "系统管理员", "ADMIN", "director", null);
  内贸销管 = await 造人("nm", "内贸销管", "SALES", "sales_mgr", "内贸");
  外贸条线 = await 造人("wd", "外贸条线", "SALES", "director", "外贸");
  内贸销售 = await 造人("ns", "内贸销售", "SALES", "sales", "内贸");
  外贸销售 = await 造人("ws", "外贸销售", "SALES", "sales", "外贸");
  没线销售 = await 造人("xs", "没线销售", "SALES", "sales", null);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

/** 造一批覆盖各种判线分支的公海客户 */
const 造一批 = async () => {
  await 公海客户({ 标签: "内贸" });
  await 公海客户({ 标签: "外贸" });
  await 公海客户({ 标签: "暂不分配" });
  await 公海客户({ 放的人: 外贸销售 });
  await 公海客户({ 放的人: 内贸销售 });
  await 公海客户({});
  await 公海客户({ 标签: "外贸", 进组: 内贸销售 });
  await 公海客户({ 标签: "内贸", 进组: 外贸销售 });
};

const 页 = (u: 人, sp: Parameters<typeof 读公海页>[1] = {}, page = 1, size = 20) => 以(u, () => 读公海页(u, sp, page, size));

describe("SQL 判线与详情页那套逐位一致（别线公海客户们 对拍）", () => {
  for (const [名, 取人] of [["内贸销管", () => 内贸销管], ["外贸条线", () => 外贸条线], ["内贸销售", () => 内贸销售], ["外贸销售", () => 外贸销售]] as const) {
    it(`${名}：SQL 别线集 = 别线公海客户们`, async () => {
      await 设开关(true);
      await 造一批();
      const u = 取人();
      const 全 = (await prisma.customerPool.findMany({ select: { customerId: true } })).map((x) => x.customerId);
      const 期望 = await 以(u, () => 别线公海客户们(u, 全));
      const 切 = (await 以(u, () => 别线切分of(u)))!;
      expect(切).not.toBeNull();
      const q = 非别线SQL(切);
      const 行 = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id AS id FROM "Customer" c WHERE c.id IN (SELECT value FROM json_each(?)) AND NOT ${q.sql}`, JSON.stringify(全), ...q.值);
      expect(new Set(行.map((r) => r.id))).toEqual(期望);
    });
  }
  it("不限线（系统管理员、没设业务线）、开关关着：不切", async () => {
    await 设开关(true);
    expect(await 以(系统管理员, () => 别线切分of(系统管理员))).toBeNull();
    expect(await 以(没线销售, () => 别线切分of(没线销售))).toBeNull();
    await 设开关(false);
    expect(await 以(内贸销售, () => 别线切分of(内贸销售))).toBeNull();
  });
});

describe("别线行只给名字、排在本线后、按名字固定顺序", () => {
  it("内贸销售：全部页签默认排序、没筛选，也不出别线行；本线行字段照旧，计数只算本线（1218 急修）", async () => {
    await 设开关(true);
    await 造一批();
    const d = await 页(内贸销售);
    const 本 = d.行.filter((r) => !r.别线);
    expect(d.行.filter((r) => r.别线)).toHaveLength(0);
    expect(本.length).toBeGreaterThan(0);
    expect(d).toMatchObject({ 本线数: 本.length, 别线数: 0, 总数: 本.length });
  });

  it("守卫：开关开 + 限线用户，全部页签默认排序、按别线客户名搜，都 0 行别线", async () => {
    await 设开关(true);
    await 公海客户({ 名: "乙本线客户", 标签: "内贸", 跟进: true });
    await 公海客户({ 名: "乙别线客户", 标签: "外贸" });
    const 默认 = await 页(内贸销售, {}, 1, 100);
    expect(默认.行.some((r) => r.别线 || r.客户名 === "乙别线客户")).toBe(false);
    const 搜别 = await 页(内贸销售, { keyword: "乙别线" });
    expect(搜别.行.map((r) => r.客户名)).not.toContain("乙别线客户");
    expect(搜别.总数).toBe(0);
    const 搜 = await 页(内贸销售, { keyword: "乙" });
    expect(搜.行.map((r) => [r.客户名, !!r.别线])).toEqual([["乙本线客户", false]]);
  });

  it("自己是组员的别线标签客户照显（本线段），不是别线", async () => {
    await 设开关(true);
    const 组员客户 = await 公海客户({ 标签: "外贸", 进组: 内贸销售 });
    const d = await 页(内贸销售);
    const r = d.行.find((x) => x.customerId === 组员客户.id)!;
    expect(r.别线).toBeUndefined();
    expect(r.入池时间).not.toBe("");
  });

  it("翻页不重不漏：每页 3 行，跨过本线 / 别线分界，拼起来 = 一页取全", async () => {
    await 设开关(true);
    await 造一批();
    await 公海客户({ 标签: "外贸" });
    await 公海客户({ 标签: "内贸" });
    const 全 = await 页(内贸销售, {}, 1, 100);
    const 拼: string[] = [];
    const 页数 = Math.ceil(全.总数 / 3);
    for (let i = 1; i <= 页数; i++) 拼.push(...(await 页(内贸销售, {}, i, 3)).行.map((r) => r.id));
    expect(拼).toEqual(全.行.map((r) => r.id));
    expect(new Set(拼).size).toBe(拼.length);
  });

  it("用了字段筛选 / 快捷 / 字段排序、只按名字搜：别线都不出", async () => {
    await 设开关(true);
    await 公海客户({ 名: "甲本线客户", 标签: "内贸", 跟进: true });
    await 公海客户({ 名: "甲别线客户", 标签: "外贸" });
    const 无 = await 页(内贸销售);
    expect(无.行.some((r) => r.别线)).toBe(false);
    for (const sp of [{ 属性: "线索池" }, { 快捷: "超时回收" }, { 排序: "follow" }, { 排序: "created-asc" }, { 跟进档: "7" }, { 号码不全: "1" }]) {
      const d = await 页(内贸销售, sp);
      expect(d.行.some((r) => r.别线), JSON.stringify(sp)).toBe(false);
      expect(d.别线数).toBe(0);
    }
    const 搜 = await 页(内贸销售, { keyword: "甲" });
    expect(搜.行.map((r) => [r.客户名, !!r.别线])).toEqual([["甲本线客户", false]]);
  });

  it("按项目名搜不能让别线客户靠项目名露面", async () => {
    await 设开关(true);
    const c = await 公海客户({ 标签: "外贸" });
    const 占位 = await 无负责人占位Id(prisma);
    await prisma.project.create({ data: { name: "独特项目名QZX", customerId: c.id, ownerId: "", creatorId: 占位 } });
    const 内贸QZX = await 页(内贸销售, { keyword: "QZX" }); expect(内贸QZX.行.map((r) => r.客户名)).not.toContain(c.name); expect(内贸QZX.总数).toBe(0);
    // 系统管理员（不限线）照旧搜得到
    expect((await 页(系统管理员, { keyword: "QZX" })).行.map((r) => r.客户名)).toContain(c.name);
  });
});

describe("限线用户本线没有、公海里只剩别线：空态说清是本业务线（别线有）", () => {
  it("只有别线客户：库里有 假、别线有 真；本线一有行就都不带别线有", async () => {
    await 设开关(true);
    await 公海客户({ 名: "仅别线客户", 标签: "外贸" });
    const d = await 页(内贸销售);
    expect(d.行.map((r) => r.客户名)).not.toContain("仅别线客户");
    expect(d).toMatchObject({ 库里有: false, 别线有: true, 本线数: 0 });
    // 不限线的人看到整个公海，没有这一格
    expect(await 页(系统管理员)).not.toHaveProperty("别线有");
    await 公海客户({ 名: "本线客户", 标签: "内贸" });
    expect(await 页(内贸销售)).toMatchObject({ 库里有: true, 别线有: false });
  });

  it("只有别线项目行：同样别线有 真，项目名不露", async () => {
    await 设开关(true);
    const 占位 = await 无负责人占位Id(prisma);
    const c = await prisma.customer.create({ data: { name: "项目客户甲", phone: "13700000001", salesOwnerId: 占位 } });
    await prisma.project.create({ data: { name: "别线项目甲", customerId: c.id, ownerId: "", creatorId: 占位, bizLine: "外贸", pooledAt: new Date(1_700_000_000_000) } });
    const d = await 页(内贸销售);
    expect(d.行.map((r) => r.项目名)).not.toContain("别线项目甲");
    expect(d).toMatchObject({ 库里有: false, 别线有: true });
  });

  it("整个公海都空：别线有 假（照旧写公海里还没有）", async () => {
    await 设开关(true);
    expect(await 页(内贸销售)).toMatchObject({ 库里有: false, 别线有: false });
  });
});

describe("开关关着 / 不限线：输出逐字不变", () => {
  it("开关关着：没有 本线数 / 别线数 / 别线 标记，行与改前一致；系统管理员开关开着也一样", async () => {
    await 造一批();
    await 设开关(false);
    const 关 = await 页(内贸销售, {}, 1, 100);
    expect(关).not.toHaveProperty("本线数");
    expect(关).not.toHaveProperty("别线数");
    expect(关.行.some((r) => "别线" in r)).toBe(false);
    expect(关.总数).toBe(8);
    const 关管 = await 页(系统管理员, {}, 1, 100);
    await 设开关(true);
    const 开管 = await 页(系统管理员, {}, 1, 100);
    expect(JSON.stringify(开管)).toBe(JSON.stringify(关管));
    const 开没线 = await 页(没线销售, {}, 1, 100);
    expect(开没线).not.toHaveProperty("别线数");
  });
});

describe("别线段走库里分页、走索引", () => {
  it("查询计划：Customer 按主键 / 索引取，没有整表扫", async () => {
    await 设开关(true);
    await 造一批();
    const 切 = (await 以(内贸销售, () => 别线切分of(内贸销售)))!;
    const 筛: 客户行筛 = { 商机: [], 订单: [], 排掉: [], 显示历史导入: true, 别线: { ...切, 模式: "别线" } };
    for (const q of [取别线一段SQL(筛, 0, 20), 别线数SQL(筛)]) {
      const 计划 = (await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${q.sql}`, ...q.值)).map((r) => r.detail);
      const 主 = 计划.filter((x) => /\b(SCAN|SEARCH) c\b/.test(x) || /\b(SCAN|SEARCH) Customer\b/.test(x));
      expect(主.length, 计划.join("\n")).toBeGreaterThan(0);
      for (const x of 主) expect(x, 计划.join("\n")).toMatch(/SEARCH .* USING (INTEGER )?PRIMARY KEY|SEARCH .* USING (COVERING )?INDEX/);
    }
    const 组织 = await 权限组织();
    expect(组织).not.toBeNull();
  });
});

describe("别线行不出：拨「显示历史导入」前后都不露别线（1212A-64b → 1218 急修）", () => {
  it("拨前拨后都没有别线行、别线计数 0；本线段照旧会变（开关只管本线）", async () => {
    await 设开关(true);
    const 占位 = await 无负责人占位Id(prisma);
    // 一位别线历史导入（项目带标记、入池不晚于标记、客户没有更晚的跟进 = 被隐藏），一位别线普通，一位本线历史导入
    const 历史 = async (标签: string, 名: string) => {
      const c = await 公海客户({ 名, 标签 });
      const 标 = new Date(Date.now() - 10 * 86400_000);
      await prisma.project.create({ data: { name: `历史项目${名}`, customerId: c.id, ownerId: "", creatorId: 占位, pooledAt: new Date(标.getTime() - 86400_000), historyHideAt: 标 } });
      return c;
    };
    await 历史("外贸", "历史别线客户");
    await 公海客户({ 名: "普通别线客户", 标签: "外贸" });
    await 历史("内贸", "历史本线客户");
    const 默认 = await 页(内贸销售, {}, 1, 100);
    const 开 = await 页(内贸销售, { 显示历史导入: "1" }, 1, 100);
    const 别名 = (d: typeof 默认) => d.行.filter((r) => r.别线).map((r) => r.客户名);
    expect(别名(默认)).toEqual([]);
    expect(别名(开)).toEqual([]);
    expect(开.行.some((r) => r.客户名 === "历史别线客户" || r.客户名 === "普通别线客户")).toBe(false);
    expect(开.别线数).toBe(0);
    expect(默认.别线数).toBe(0);
    // 本线段：显示历史导入后多出历史本线客户
    expect(默认.行.some((r) => r.客户名 === "历史本线客户")).toBe(false);
    expect(开.行.some((r) => r.客户名 === "历史本线客户")).toBe(true);
  });
});

describe("缓存键：不沾公海客户的人按业务线共用，沾到的人单独一份（1212A-64b）", () => {
  const 键 = async (u: 人) => {
    const 切 = (await 以(u, () => 别线切分of(u)))!;
    const q = 别线数SQL({ 商机: [], 订单: [], 排掉: [], 别线: { ...切, 模式: "别线" } });
    return JSON.stringify([q.sql, q.值]);
  };
  it("两位没沾到公海客户的内贸销售：键相同；不同线不同；键里没有本人 id", async () => {
    await 设开关(true);
    await 造一批();
    const 内贸乙 = await 造人("ns2", "内贸乙", "SALES", "sales", "内贸");
    const 外贸乙 = await 造人("ws2", "外贸乙", "SALES", "sales", "外贸");
    expect(await 键(内贸乙)).not.toContain(内贸乙.id);
    expect(await 键(内贸销管)).toBe(await 键(内贸乙));
    expect(await 键(外贸乙)).not.toBe(await 键(内贸乙));
  });
  it("以组员 / 负责人身份沾到公海客户的人：键里带本人 id，各自一份，不串人", async () => {
    await 设开关(true);
    await 造一批(); // 内贸销售 在其中一位外贸标签客户里是组员，外贸销售 在另一位里是组员
    const 内贸乙 = await 造人("ns2", "内贸乙", "SALES", "sales", "内贸");
    const k组员 = await 键(内贸销售);
    expect(k组员).toContain(内贸销售.id);
    expect(k组员).not.toBe(await 键(内贸乙));
    const 负责 = await 造人("ns3", "内贸丙", "SALES", "sales", "内贸");
    await 公海客户({ 标签: "外贸" });
    await prisma.customer.updateMany({ where: { name: { startsWith: "公海客户" }, bizLine: "外贸", pool: { isNot: null } }, data: { salesOwnerId: 负责.id } });
    expect(await 键(负责)).toContain(负责.id);
    expect(await 键(负责)).not.toBe(await 键(内贸销售));
  });
  it("共用键不改结果：没沾到的人的别线集 = 逐位判线的别线集（别线公海客户们 对拍）", async () => {
    await 设开关(true);
    await 造一批();
    const 内贸乙 = await 造人("ns2", "内贸乙", "SALES", "sales", "内贸");
    const 全 = (await prisma.customerPool.findMany({ select: { customerId: true } })).map((x) => x.customerId);
    const 期望 = await 以(内贸乙, () => 别线公海客户们(内贸乙, 全));
    const 切 = (await 以(内贸乙, () => 别线切分of(内贸乙)))!;
    expect(切.我).toBeNull();
    const q = 非别线SQL(切);
    const 行 = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id AS id FROM "Customer" c WHERE c.id IN (SELECT value FROM json_each(?)) AND NOT ${q.sql}`, JSON.stringify(全), ...q.值);
    expect(new Set(行.map((r) => r.id))).toEqual(期望);
  });
});

describe("公海按业务线开着：先出行（1214A-06）和 读公海页 逐行相等", () => {
  /** 别线项目行：客户不在客户公海、项目在项目公海、标签是别的线（项目属线条件 判别线） */
  const 别线项目 = async (名: string, 标签: string) => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await prisma.customer.create({ data: { name: `项目客户${名}`, phone: `137${String((序号 += 1)).padStart(8, "0")}`, salesOwnerId: 占位 } });
    await prisma.project.create({ data: { name: `别线项目${名}`, customerId: c.id, ownerId: "", creatorId: 占位, bizLine: 标签, pooledAt: new Date(1_000_000_000_000) } });
  };
  const 先 = (u: 人, sp: Parameters<typeof 读公海页>[1], page: number, size: number) => 以(u, () => 读公海页先出行(u, sp, page, size));
  it("本线放满一页、有别线客户和别线项目行：每一页先出的行 = 读公海页的行，别线行只在末段出现一次", async () => {
    await 设开关(true);
    for (let i = 0; i < 4; i++) await 公海客户({ 标签: "内贸" });
    await 公海客户({ 标签: "外贸" });
    await 公海客户({ 标签: "外贸" });
    for (const 名 of ["甲", "乙", "丙", "丁"]) await 别线项目(名, "外贸");
    for (const u of [内贸销售, 内贸销管]) {
      const 全 = await 页(u, {}, 1, 100);
      expect(全.别线数, "别线行不出，计数只算本线").toBe(0);
      expect(全.总数, "造数要有本线行").toBeGreaterThan(2);
      expect(全.行.some((r) => r.别线)).toBe(false);
      const 页数 = Math.ceil(全.总数 / 3);
      let 先出次 = 0;
      const 拼: string[] = [];
      for (let i = 1; i <= 页数; i++) {
        const 应 = await 页(u, {}, i, 3);
        const 得 = await 先(u, {}, i, 3);
        if ("先出" in 得) {
          先出次++;
          expect(得.行, `${u.name} 第 ${i} 页`).toEqual(应.行);
          expect(得.行.some((r) => r.别线), `${u.name} 第 ${i} 页先出的不能带别线行`).toBe(false);
          const 数 = await 得.计数;
          expect(数).toMatchObject({ 总数: 应.总数, 本线数: 应.本线数, 别线数: 应.别线数 });
          拼.push(...得.行.map((r) => r.id));
        } else {
          expect(得.行).toEqual(应.行);
          拼.push(...得.行.map((r) => r.id));
        }
      }
      expect(先出次, "至少第 1 页走先出").toBeGreaterThan(0);
      // 翻完所有页：每行只出现一次（别线行不在首页露、末页又出）
      expect(new Set(拼).size).toBe(拼.length);
      expect(拼).toEqual(全.行.map((r) => r.id));
    }
  });
});

describe("开关开着：各角色行数逐个对拍，先出行和 读公海页 逐页相等（1214A-poolid）", () => {
  /** 渠道运营：不挂销售角色，业务线照样限在自己的线上 */
  const 造渠运 = () => 造人("co", "内贸渠运", "SALES", "channel_ops", "内贸");
  const 先 = (u: 人, sp: Parameters<typeof 读公海页>[1], page: number, size: number) => 以(u, () => 读公海页先出行(u, sp, page, size));
  it("销售 / 销管 / 条线总管理 / 渠道运营 / 系统管理员 / 没设线：总数 = 公海全部，别线行数 = 别线公海客户们 的别线集，别线行只有名字", async () => {
    await 设开关(true);
    await 造一批();
    const 渠运 = await 造渠运();
    const 全 = (await prisma.customerPool.findMany({ select: { customerId: true } })).map((x) => x.customerId);
    const 不限线 = new Set([系统管理员.id, 没线销售.id]);
    for (const u of [内贸销售, 外贸销售, 内贸销管, 外贸条线, 渠运, 系统管理员, 没线销售]) {
      const 期望别线 = await 以(u, () => 别线公海客户们(u, 全));
      const d = await 页(u, {}, 1, 100);
      // 别线行整行不出：总数 = 公海全部 − 别线集（别线集是 SQL / 逐位判线对拍过的那份）
      expect(d.总数, `${u.name} 总数`).toBe(全.length - 期望别线.size);
      const 别 = d.行.filter((r) => r.别线);
      expect(别, `${u.name} 别线行不出`).toHaveLength(0);
      expect(d.行.some((r) => r.customerId && 期望别线.has(r.customerId)), `${u.name} 别线集不露面`).toBe(false);
      if (不限线.has(u.id)) expect(别, `${u.name} 不限线`).toHaveLength(0);
      for (const r of 别) expect(r, `${u.name} 别线行遮法`).toMatchObject({ 进程: null, 进程明细: null, 最后跟进: null, 入池时间: "", 创建时间: "", 入池原因: "—", 项目名: null });
      // 别线行都排在本线之后
      expect(d.行.map((r) => !!r.别线)).toEqual([...d.行.filter((r) => !r.别线).map(() => false), ...别.map(() => true)]);
      // 先出行：逐页和 读公海页 一样
      const 页数 = Math.ceil(d.总数 / 3);
      for (let i = 1; i <= 页数; i++) {
        const 应 = await 页(u, {}, i, 3);
        const 得 = await 先(u, {}, i, 3);
        expect(得.行, `${u.name} 第 ${i} 页`).toEqual(应.行);
        // 不限线的人没有 本线数 / 别线数 这两格（读公海页 里也没有），只对总数
        if ("先出" in 得) expect(await 得.计数).toMatchObject({ 总数: 应.总数, ...("本线数" in 应 ? { 本线数: 应.本线数, 别线数: 应.别线数 } : {}) });
      }
    }
  });
  it("别线切分的「我」（沾到公海客户）：自己负责、已加入的组员项目算沾到；邀请中、项目已删、客户不在公海都不算", async () => {
    await 设开关(true);
    await 造一批();
    const 占位 = await 无负责人占位Id(prisma);
    const 我 = async (u: 人) => (await 以(u, () => 别线切分of(u)))!.我;
    const 邀 = await 造人("inv", "邀请中", "SALES", "sales", "内贸");
    const 删 = await 造人("del", "项目已删", "SALES", "sales", "内贸");
    const 非公海 = await 造人("npl", "客户不在公海", "SALES", "sales", "内贸");
    const 负责 = await 造人("own", "自己负责", "SALES", "sales", "内贸");
    const 组员 = await 造人("mem", "已加入组员", "SALES", "sales", "内贸");
    const 公海外客户 = await prisma.customer.create({ data: { name: "公海外客户", phone: "13800000001", salesOwnerId: 占位 } });
    const 公海内客户 = await 公海客户({ 标签: "外贸" });
    const 挂 = async (客户Id: string, u: 人, o: { inviteStatus?: string; 已删?: boolean } = {}) => {
      const p = await prisma.project.create({ data: { name: `沾到${u.name}`, customerId: 客户Id, ownerId: "", creatorId: 占位, ...(o.已删 ? { deletedAt: new Date(1_000_000_000_000) } : {}) } });
      await prisma.projectMember.create({ data: { projectId: p.id, userId: u.id, inviteStatus: o.inviteStatus ?? "JOINED" } });
    };
    await 挂(公海内客户.id, 邀, { inviteStatus: "INVITED" });
    await 挂(公海内客户.id, 删, { 已删: true });
    await 挂(公海外客户.id, 非公海);
    await 挂(公海内客户.id, 组员);
    await prisma.customer.update({ where: { id: 公海内客户.id }, data: { salesOwnerId: 负责.id } });
    expect(await 我(邀)).toBeNull();
    expect(await 我(删)).toBeNull();
    expect(await 我(非公海)).toBeNull();
    expect(await 我(负责)).toBe(负责.id);
    // 组员那位：客户的负责人已改成「负责」，组员路径单独成立
    expect(await 我(组员)).toBe(组员.id);
  });
});
