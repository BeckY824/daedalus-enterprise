/**
 * 客户页服务端取数并起来跑（perf/ent-customers-parallel，11-26）以后，页面上每样数都和改前一样。
 *
 * 改的是顺序（看板视图提前起看板那份、0 条时的公海兜底和主查询一起跑、JSX 里一串 await 并进 Promise.all），不是口径：
 * 这里按「列表 / 看板」×「不带 / 带关键词、有结果 / 0 条 / 公海里有」×「按金额以外的排序（不走关键词分页那条快路）」×
 * 销售、销售管理、总管理、系统管理员，把交给 CustomersView 的那几样数（总数、页码、页签数、公海匹配提示、
 * 批量按钮那几样开关和 id 名单、删除挡、看板卡片）摊成一张表钉住。快照是改前跑出来的（c7609a60）
 */
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  看法: "" as string,
  在请求: false,
  /** 页面向公海那边（pool="1"）查了几次：关键词分页 + 客户筛选条件 */
  查公海: 0,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: (k: string) => (k === "customers-view" && mocks.看法 ? { name: k, value: mocks.看法 } : undefined) };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/query", async (原) => {
  const m = await 原<typeof import("@/app/(app)/customers/query")>();
  const 数 = <A extends [{ pool?: string }, ...unknown[]], R>(f: (...a: A) => R) => (...a: A): R => {
    if (a[0]?.pool === "1") mocks.查公海++;
    return f(...a);
  };
  return { ...m, 关键词分页: 数(m.关键词分页), 客户筛选条件: 数(m.客户筛选条件) };
});
// E-797 第 1 条：项目模式的「公海里有 N 位匹配」直接取公海页那个查询（公海页能搜到几位 = 读公海页），也算一次「查公海」
vi.mock("@/lib/enterprise/unified-pool-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/unified-pool-db")>();
  return { ...m, 公海页能搜到几位: (...a: Parameters<typeof m.公海页能搜到几位>) => { mocks.查公海++; return m.公海页能搜到几位(...a); } };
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

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId: string | null = null, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};

let 人们: Record<string, 人> = {};
const 名表 = new Map<string, string>();
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.看法 = "";
  mocks.查公海 = 0;
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  名表.clear();
  const 总 = await 造人("zong", "director");
  const 销管 = await 造人("xg", "sales_mgr", 总.id);
  const 甲 = await 造人("jia", "sales", 销管.id);
  const 乙 = await 造人("yi", "sales");
  const 系管 = await 造人("sys", "admin", null, "ADMIN");
  人们 = { 销售: 甲, 销售管理: 销管, 总管理: 总, 系统管理员: 系管 };
  for (const u of [总, 销管, 甲, 乙, 系管]) 名表.set(u.id, u.name);
  const 客户 = async (name: string, ownerId: string, 项目 = 0) => {
    const c = await prisma.customer.create({ data: { name, phone: `139${String(名表.size).padStart(8, "0")}`, salesOwnerId: ownerId } });
    名表.set(c.id, name);
    for (let j = 0; j < 项目; j++) {
      await prisma.project.create({ data: { name: `${name}-项目${j}`, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "方案敲定" } });
    }
    return c;
  };
  await 客户("关键甲一", 甲.id, 1);
  await 客户("关键甲二", 甲.id, 2);
  await 客户("关键乙一", 乙.id, 1);
  await 客户("普通销管", 销管.id, 0);
  // 公海里的两位：一位原负责人是甲（甲领不回），一位是乙
  for (const [n, o] of [["海里关键", 甲.id], ["海里另一", 乙.id]] as const) {
    const c = await 客户(n, o, 1);
    await prisma.customerPool.create({ data: { customerId: c.id, userId: o, reason: "手动" } });
  }
  // 直接塞的公海行没走放回公海的动作，回避只认 poolPrevOwnerId 列，补一遍回填（等于上线跑回填）
  await 回填放回人列(prisma);
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

type P = Record<string, unknown> & { rows: { id: string; name: string }[] };
const 名 = (ids: unknown) => (Array.isArray(ids) ? ids.map((x) => 名表.get(String(x)) ?? String(x)).sort() : ids);

async function 打开(sp: Record<string, string>, 谁: 人): Promise<P> {
  mocks.user = { ...谁 };
  忘掉企业版范围();
  mocks.在请求 = true;
  try {
    const el = (await 以谁的身份(谁.id, () => CustomersPage({ searchParams: Promise.resolve(sp) } as never))) as { props: P };
    return el.props;
  } finally {
    mocks.在请求 = false;
  }
}

/** 交给 CustomersView 的数摊平：id 换成名字、排好序，函数 / 元素只记有没有 */
function 摊(p: P) {
  const 看板 = (p.看板体 as { props?: { 列?: { 行?: { name?: string }[] }[] } } | undefined)?.props;
  return {
    total: p.total,
    page: p.page,
    requestedPage: p.requestedPage,
    公海数: p.公海数,
    客户数: p.客户数,
    // 看板视图不画「公海里有 N 位匹配 ›」：它只在 DataList 的表格空态（没对上）里，看板视图表格整块换成 替表格（看板体），这一格不渲染；
    // 页面在看板视图里不再数它（省一次公海兜底查询），这里不比
    公海里匹配: p.看板体 === undefined ? p.公海里匹配 : "看板视图不画",
    rows: p.rows.map((r) => r.name),
    能分配公海: p.能分配公海,
    能转出自己的: p.能转出自己的,
    能新建和领取: p.能新建和领取,
    公海分给: Array.isArray(p.公海分给) ? (p.公海分给 as { name: string }[]).map((u) => u.name).sort() : p.公海分给,
    能删: p.能删,
    删不了: 名(p.删不了ids),
    放不了: 名(p.放不了ids),
    公海别线: 名(p.公海别线ids),
    原负责人领不回: 名(p.原负责人领不回ids),
    只读: 名(p.只读ids),
    自动分配: typeof p.自动分配预看 === "function",
    阶段太多: p.阶段太多,
    仅项目行: Array.isArray(p.仅项目行) ? (p.仅项目行 as unknown[]).length : undefined,
    看板: p.看板体 === undefined ? null : (看板?.列 ?? []).flatMap((c) => (c.行 ?? []).map((r) => r.name)).sort(),
  };
}

const 组合: [string, Record<string, string>][] = [
  ["不带", {}],
  ["关键词有结果", { keyword: "关键" }],
  ["关键词只在公海", { keyword: "海里" }],
  ["关键词哪都没有", { keyword: "无此人" }],
  ["慢路有结果", { keyword: "关键", sort: "created-asc" }],
  ["慢路只在公海", { keyword: "海里", sort: "created-asc" }],
  ["只筛等级零条", { level: "A" }],
];

describe("客户页并起来取数：交给 CustomersView 的数和改前一样", () => {
  for (const 看法 of ["list", "board"] as const) {
    it(`${看法}：四个角色 × 七种查询`, async () => {
      mocks.看法 = 看法 === "board" ? "board" : "";
      const 表: Record<string, unknown> = {};
      for (const [角色, 谁] of Object.entries(人们)) {
        for (const [k, sp] of 组合) 表[`${角色}/${k}`] = 摊(await 打开(sp, 谁));
      }
      expect(表).toMatchSnapshot();
    });
  }
});

describe("公海关键词查询按需（11-26 小修 h）：客户页签搜到人不跑，0 条才跑", () => {
  for (const [名, sort] of [["快路", undefined], ["慢路", "created-asc"]] as const) {
    it(`${名}：客户有结果时不查公海，提示 0`, async () => {
      const p = await 打开({ keyword: "关键", ...(sort ? { sort } : {}) }, 人们.销售管理);
      expect(p.rows.length).toBeGreaterThan(0);
      expect(p.公海里匹配).toBe(0);
      expect(mocks.查公海).toBe(0);
    });
    it(`${名}：客户 0 条时才查公海，提示照出`, async () => {
      const p = await 打开({ keyword: "海里", ...(sort ? { sort } : {}) }, 人们.销售管理);
      expect(p.rows.length).toBe(0);
      expect(p.公海里匹配).toBe(2);
      expect(mocks.查公海).toBeGreaterThan(0);
    });
  }
  it("不带关键词、客户有结果：不查公海", async () => {
    await 打开({}, 人们.销售管理);
    expect(mocks.查公海).toBe(0);
  });
  // O1-N2 → E-797：项目模式点过去是公海页，N 取公海页同一个查询（读公海页）；这批公海里没有历史导入隐藏的，和公海总数一致
  it("范围 0 条、没关键词没筛选：提示 = 公海页总数（这批数据里等于公海总数），查一次公海页", async () => {
    const p = await 打开({ scope: "joined" }, 人们.销售);
    expect(p.rows.length).toBe(0);
    expect(p.公海数).toBeGreaterThan(0);
    expect(p.公海里匹配).toBe(p.公海数);
    expect(mocks.查公海).toBeGreaterThan(0);
  });
  it("范围 + 负责人（去公海时都会清掉）0 条、没别的筛选：提示 = 公海页总数", async () => {
    const p = await 打开({ scope: "joined", salesOwnerId: 人们.销售.id }, 人们.销售);
    expect(p.rows.length).toBe(0);
    expect(p.公海数).toBeGreaterThan(0);
    expect(p.公海里匹配).toBe(p.公海数);
    expect(mocks.查公海).toBeGreaterThan(0);
  });
  it("范围 0 条、带关键词：查公海页、提示照出；没关键词只带别的筛选（公海页筛不了）：不查、不提示（E-797）", async () => {
    const a = await 打开({ scope: "joined", keyword: "海里" }, 人们.销售);
    expect(a.rows.length).toBe(0);
    expect(mocks.查公海).toBeGreaterThan(0);
    mocks.查公海 = 0;
    const b = await 打开({ scope: "joined", level: "A" }, 人们.销售);
    expect(b.rows.length).toBe(0);
    expect(b.公海里匹配).toBe(0);
    expect(mocks.查公海).toBe(0);
  });
});

/*
 * E-797 第 1 条（Even 选 A）：客户页「公海里有 N 位匹配 ›」的 N = 点过去的公海页（/pool?keyword=…）上的总数，
 * 同一个 读公海页（pool/page.tsx 就是这么调的）；公海页搜不到号码，搜号码时这里不提示
 */
describe("E-797 第 1 条：公海里有 N 位匹配 = 公海页同一个查询的总数", () => {
  const 公海页总数 = async (谁: 人, keyword: string) => {
    mocks.user = { ...谁 };
    忘掉企业版范围();
    const { 读公海页 } = await import("@/lib/enterprise/unified-pool-db");
    const { 读公海页筛 } = await import("@/app/(app)/pool/filters");
    const 筛 = 读公海页筛({ keyword });
    return (await 以谁的身份(谁.id, () => 读公海页(谁, { 属性: 筛.attr, 快捷: 筛.quick, 排序: 筛.sort, keyword: 筛.keyword, 来源: 筛.channelId }, 1, 20))).总数;
  };
  it("销售（原负责人回避）、销售管理、总管理、系统管理员、设了业务线的销售管理：搜词 0 条时 N 和公海页总数一致", async () => {
    const 线管 = await 造人("xgwm", "sales_mgr", 人们.总管理.id);
    await prisma.entMember.update({ where: { userId: 线管.id }, data: { line: "外贸" } });
    const 谁们: Record<string, 人> = { ...人们, 设了业务线的销售管理: 线管 };
    let 有提示 = 0;
    for (const [角色, 谁] of Object.entries(谁们)) {
      for (const keyword of ["海里", "海里关键", "海里另一", "无此人"]) {
        const p = await 打开({ keyword }, 谁);
        if (p.rows.length > 0) continue; // 客户页签自己有结果的，不出提示
        const 公海 = await 公海页总数(谁, keyword);
        expect(p.公海里匹配, `${角色}/${keyword}`).toBe(公海);
        if (公海 > 0) 有提示++;
      }
    }
    expect(有提示).toBeGreaterThan(0);
    // 回避：甲是「海里关键」的原负责人，公海页上他看不到这一位，提示也不数它（和公海页同一把尺）
    expect((await 打开({ keyword: "海里关键" }, 人们.销售)).公海里匹配).toBe(await 公海页总数(人们.销售, "海里关键"));
  });
  it("搜公海客户的完整手机号：公海页搜不到号码，这里不提示（N = 0）", async () => {
    const 海 = await prisma.customer.findFirstOrThrow({ where: { name: "海里关键" } });
    expect(海.phone).toMatch(/^139/);
    for (const 角色 of ["总管理", "系统管理员", "销售管理"]) {
      const p = await 打开({ keyword: 海.phone }, 人们[角色]);
      expect(p.rows.length, 角色).toBe(0);
      expect(await 公海页总数(人们[角色], 海.phone), 角色).toBe(0);
      expect(p.公海里匹配, 角色).toBe(0);
    }
  });
  it("E-829：搜到的公海客户里有历史导入隐藏批：N 不含隐藏批，另给被藏掉的数（各角色和公海页一致）", async () => {
    const 隐 = await prisma.customer.create({ data: { name: "海里藏起甲", phone: "", salesOwnerId: 人们.总管理.id, lastFollowAt: new Date("2026-11-14T00:00:00Z") } });
    await prisma.customerPool.create({ data: { customerId: 隐.id, userId: null, reason: "手动", at: new Date("2026-11-14T00:00:00Z") } });
    await prisma.project.create({ data: { name: "藏起项目", customerId: 隐.id, ownerId: 人们.总管理.id, creatorId: 人们.总管理.id, pooledAt: new Date("2026-11-14T00:00:00Z"), historyHideAt: new Date("2026-12-10T00:00:00Z") } });
    let 验了 = 0;
    for (const 角色 of ["销售", "销售管理", "总管理", "系统管理员"]) {
      const 全 = await 打开({ keyword: "海里" }, 人们[角色]);
      if (全.rows.length > 0) continue;
      验了++;
      expect(全.公海里隐藏, `${角色}/海里`).toBe(1);
      expect(全.公海里匹配, `${角色}/海里`).toBe(await 公海页总数(人们[角色], "海里"));
      const 只藏 = await 打开({ keyword: "藏起甲" }, 人们[角色]);
      expect([只藏.公海里匹配, 只藏.公海里隐藏], `${角色}/藏起甲`).toEqual([0, 1]);
    }
    expect(验了).toBeGreaterThan(0);
    expect((await 打开({ keyword: "无此人" }, 人们.总管理)).公海里隐藏).toBe(0);
  });
  it("没关键词、只带别的筛选（等级）0 条：公海页筛不了这个条件，不提示", async () => {
    expect((await 打开({ level: "A" }, 人们.总管理)).公海里匹配).toBe(0);
  });
});

describe("统一公海空态提示补项目行（#846 页面接线）", () => {
  // 客户不进客户公海，名下 2 个项目进项目公海：公海页并成 1 位。负责人不是打开页面的销售，免得「我参与的」把他算进列表
  async function 放两个项目进公海() {
    const 主人 = 人们.销售管理;
    const c = await prisma.customer.create({ data: { name: "仅项目海", phone: "13900008801", salesOwnerId: 主人.id } });
    for (let j = 0; j < 2; j++) {
      await prisma.project.create({
        data: { name: `仅项目海-项目${j}`, customerId: c.id, ownerId: 主人.id, creatorId: 主人.id, phase: "商机", node: "方案敲定", pooledAt: new Date() },
      });
    }
  }

  it("销售以我参与的打开、客户 0 条且没关键词：提示 = 页签公海数 + 1（两个项目并成一位），会查公海", async () => {
    await 放两个项目进公海();
    const p = await 打开({ scope: "joined" }, 人们.销售);
    expect(p.rows.length).toBe(0);
    expect(p.公海数).toBeGreaterThan(0);
    expect(p.公海里匹配).toBe((p.公海数 as number) + 1);
    expect(mocks.查公海).toBeGreaterThan(0);
  });

  it("同数据带关键词：提示仍只数客户公海，不加项目行", async () => {
    await 放两个项目进公海();
    const p = await 打开({ scope: "joined", keyword: "海里" }, 人们.销售);
    expect(p.rows.length).toBe(0);
    expect(p.公海数).toBeGreaterThan(0);
    // 「海里」只打在客户公海上；项目行那位不进这个词，提示保持页签公海数，不另加 1
    expect(p.公海里匹配).toBe(p.公海数);
    expect(mocks.查公海).toBeGreaterThan(0);
  });
});
