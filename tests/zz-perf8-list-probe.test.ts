/**
 * 客户列表一次打开发多少条 SQL（11-12 客户详情合并第 3 批：表格加「当前节点」「项目数」两列）。
 * 客户列表 HTML p95 约 310–360ms，速度线 400ms：两列要一句合并取（这一页的客户一次取项目），不能每行各查一遍。
 * 钉的是：按组织看的销售打开客户列表（这一页 6 位客户、各挂 0–3 个项目），一共不超过 上限 条；
 * 每行各查一次的话 6 位客户就多 6 条以上，这里就红。
 *
 * 量法同 tests/ent-cust-detail-queries.test.ts：生成的 PrismaClient 换成带 query 事件的子类，react 的 cache() 换成一次请求内记住
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
// 这份用例数「一次渲染 / 一轮」的句数，或换了库连接串（指纹对不上）：关掉组织的跨请求缓存（11-28 F2，lib/request-memo.ts），照旧量渲染内的条数
process.env.CRM_CROSS_REQ_CACHE = "0";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>(), 缓存: new Map<unknown, Map<string, unknown>>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
vi.mock("react", async (原) => {
  const m = await 原<typeof import("react")>();
  const cache = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    let 表 = 记.缓存.get(fn);
    if (!表) 记.缓存.set(fn, (表 = new Map()));
    const k = JSON.stringify(a);
    if (!表.has(k)) 表.set(k, fn(...a));
    return 表.get(k) as R;
  };
  return { ...m, default: { ...m, cache }, cache };
});

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  /** 客户页记的「列表 / 看板」（lib/customers-view-pref.ts 的 cookie）；空 = 没记 */
  看法: "" as string,
  在请求: false,
}));
// 只在打开页面那一下像在请求里（别的时候照真的一样抛：限定层等靠「不在请求里」认出是测试自己在造数据、清库）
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
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐 } from "./query-log";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomersPage from "@/app/(app)/customers/page";
import ProjectsPage from "@/app/(app)/projects/page";
import { 最近有动静的, 设阶段命中上限 } from "@/lib/project/customer-list-projects";
import { 市场成员key } from "@/lib/enterprise/market";
import { 企业版根目录 } from "@/lib/enterprise/nav";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 收客户页面筛选 } from "@/lib/ai-page-filters";
import { 三态标字, type 三态标 } from "@/lib/enterprise/tri-state-label";
import { 客户筛选条件, 关键词分页 } from "@/app/(app)/customers/query";

/**
 * 上限：11-12 改前实测 35 条；加两列后 37 条，页头摆离职交接（C15）后 38 条（多 1 条；离职交接入口里的下属、停用下属改从组织里取，不再另查；这一页的项目一句 + 项目上我加入没有一句，和每页几位客户无关；公海项目不算，不用再读回避名单）+ 小余量。
 * 11-14 第二轮提速：这一屏五类字典先预读（合成两句，原来各读一遍）、公海页签数一次渲染只数一遍（原来页签数和角标各数一遍），41 → 32 条，上限跟着收到 34。
 * 往上调之前先 CUST_LIST_QUERY_DUMP=<文件> 跑一遍看明细，是不是又每行查了一遍
 */
const 客户列表查询上限 = 34;
/**
 * 看板视图（cookie 记着「看板」）：客户页的页头、页签数、筛选选项照取，这一页客户行和两列不取，多取项目看板那一份（projects/board-page.tsx）。
 * 11-12 实测 48 条（客户页页头那份 ~22 + 项目看板那份 ~26），客户、项目多少不变（见用例）；上限 = 实测 + 小余量。
 * 11-14 第二轮：页头那份同上少了字典、公海数的重复，50 → 41 条，上限收到 44
 */
const 客户页看板查询上限 = 44;
/**
 * 客户三态开着（11-12 三态界面 B 组，P-界面-19 ①）：「状态」一列一次取钟，内外贸两套进公海天数不同再一句项目选套 —— 比关着多 ≤ 2 条。
 * 上限 = 关着的上限 + 2
 */
const 客户列表三态开着上限 = 客户列表查询上限 + 2;
/**
 * /projects（项目页，看板 / 列表在浏览器里切，服务端两份都取）：改成看板每列各自取数（11-12）以后——
 * 列表这一页先只取 id，再和看板每列的卡片一起一句 include（最近留痕另一句 groupBy，替掉原来 include 里的那一句）：比改前 23 条多 1 条 = 24；
 * 每有一列超过 20 个，多 1 句只取这一列前 20 的 id。按负责人排 25 → 26（同上多 1 条；这一页落在几位名下都最多 3 句，不随人数涨）。
 * 11-19 看板上的「我的卡点」拿掉（只留复盘页），不再取它：24 → 21、26 → 23
 * 12-01 订单阶段金额改取合同金额：看板列头合计的 groupBy 拆成两句（订单且有合同金额那批 / 其余，见 order-amount.ts 按展示金额分组），多 1 句：21 → 22、23 → 24
 * 12-02 历史成交・无合同（E-672 第四节）：按展示金额分组再多 1 句数标记单的个数（只数 source 为该值、订单、合同金额空的），22 → 23、24 → 25
 */
// 12-06 叠加预演：教练申请入项目组（P-教练-28，9c525bf83）列表取数多一句 待我批的申请（项目负责人收件箱，读 ProjectMember 待批行；和 待我回的邀请 条件不同、不并），24 → 25、26 → 27
const 项目页查询数 = 25; // E-846：多一句「我建的别人负责的」候选（不带筛选，走 creatorId 索引）

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId: string | null = null): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};

let 甲: 人, 乙: 人, 经理: 人;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.看法 = "";
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  经理 = await 造人("jl", "sales");
  甲 = await 造人("jia", "sales", 经理.id);
  乙 = await 造人("yi", "sales");
  for (let i = 0; i < 6; i++) {
    const c = await prisma.customer.create({ data: { name: `列表客户${i}`, phone: `1390000010${i}`, salesOwnerId: 甲.id } });
    for (let j = 0; j < i % 4; j++) {
      await prisma.project.create({ data: { name: `项目${i}-${j}`, customerId: c.id, ownerId: j === 2 ? 乙.id : 甲.id, creatorId: j === 2 ? 乙.id : 甲.id, phase: "商机", node: "方案敲定" } });
    }
  }
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

/** 打开一次客户列表：先热一遍，再清掉请求内缓存量第二遍 */
async function 量(sp: Record<string, string> = {}, 谁: 人 = 甲, 页 = CustomersPage as (a: never) => Promise<unknown>): Promise<{ 句: string[]; el: unknown }> {
  mocks.user = { ...谁 };
  const 开 = async () => {
    mocks.在请求 = true;
    try { return await 以谁的身份(谁.id, () => 页({ searchParams: Promise.resolve(sp) } as never)); } finally { mocks.在请求 = false; }
  };
  // 热身前也清：上一条用例的请求内缓存还留着（库已经清过），热身就不会把第一次读顺手建的字典建上
  记.缓存.clear();
  await 开();
  // 热两遍：清过的库第一次打开会顺手补字典、写记号（Setting），设置缓存按库指纹作废（lib/settings.ts），
  // 只热一遍的话量的那一遍要多一句重读 Setting——数的就成了「第一次打开」而不是平常打开。
  // 第二遍不再写库就不会再重读；要是每次打开都写库，量的那一遍照样多出重读，照样红
  记.缓存.clear();
  await 开();
  记.缓存.clear(); 记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
  let el: unknown;
  try { el = await 开(); await 都等齐(记.们, 记.句); } finally { 记.开 = false; }
  return { 句: 记.句, el };
}


describe("probe-list", () => {
  it("列表各角色句数", async () => {
    const 管 = await 造人("adm", "admin");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 经理.id } });
    await prisma.entMember.update({ where: { userId: 经理.id }, data: { bizRole: "sales_mgr" } });
    忘掉企业版范围(); invalidateSettingsCache();
    const 数: string[] = [];
    for (const [名, 谁] of [["销售", 甲], ["销售管理", 经理], ["系统管理员", 管]] as const) {
      const a = (await 量({}, 谁)).句.length; const b = (await 量({}, 谁)).句.length;
      数.push(`${名} ${a} ${b}`);
    }
    expect(数.join(" | ")).toBe("TMP");
  });
});
