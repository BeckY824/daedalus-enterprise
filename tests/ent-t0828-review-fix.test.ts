/**
 * T-0827 / T-0828 审后修：末尾那句不靠猜头句、不随有没有别线项目变；公海页怎么问都不出别线客户；停在公海页问别的数不套这一页。
 * 两份真数据比：有别线公海项目、没有别线公海项目。名字全是编的；时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as unknown }));
const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", n: 0 }));
const 读页 = vi.hoisted(() => ({ 行数: [] as number[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.n += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { for (const ch of model.answer) token(ch); return model.answer; },
}));
vi.mock("@/lib/enterprise/unified-pool-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/unified-pool-db")>();
  return { ...m, 读公海页: (...a: Parameters<typeof m.读公海页>) => { 读页.行数.push(a[3]); return m.读公海页(...a); } };
});

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 别线公海没算句, 别线没找到句, 是拒答 } from "@/lib/agent/pool-line-note";
import { 认意图 } from "@/lib/agent/intents";
import { 按本页说法 } from "@/lib/ai-page-filters";
import { SCHEMAS } from "@/lib/agent/schemas";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0828r_me", 总 = "t0828r_boss";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 人 = (id: string) => ({ id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", avatar: null });

async function 公海客户(名: string, 线: string, 阶段: string | null, 跟进状态?: string) {
  const c = await prisma.customer.create({ data: { name: 名, phone: "", createdAt: 现在, bizLine: 线, salesOwnerId: 总, ...(跟进状态 ? { followStatus: 跟进状态 } : {}), pool: { create: { userId: 总, reason: "" } } } });
  if (阶段) await prisma.project.create({ data: { name: `${名}的项目`, customerId: c.id, ownerId: 总, creatorId: 总, phase: 阶段, node: "潜客培育", pooledAt: 现在 } });
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1"); vi.stubEnv("AGENT_INTENTS", "0");
  await resetDb();
  await setSetting("business", { projectMode: true });
  await setSetting(公海按线开关key, true);
  for (const [id, bizRole] of [[我, "sales"], [总, "director"]] as const) {
    await prisma.user.create({ data: { ...人(id), avatar: undefined, password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  }
  await 公海客户("编造华东一", "内贸", "订单");
  await 公海客户("编造华南二", "内贸", "线索");
  const c = await prisma.customer.create({ data: { name: "编造我的客户", phone: "", createdAt: 现在, bizLine: "内贸", salesOwnerId: 我 } });
  await prisma.project.create({ data: { name: "编造我的项目", customerId: c.id, ownerId: 我, creatorId: 我, phase: "订单", node: "潜客培育", createdAt: 现在, signDate: 现在 } });
  登录.user = 人(我); model.calls = []; model.n = 0; 读页.行数 = [];
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 放别线 = async () => { await 公海客户("编造华东三", "外贸", "商机", "已试听"); 忘掉企业版范围(); };
async function 问X(calls: typeof model.calls, answer: string) {
  model.calls = [...calls]; model.answer = answer;
  let 屏 = "";
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: "帮我看看", 原话: "帮我看看", user: { id: 我, name: "编造甲" }, b }, { onToken: (t) => { 屏 += t; }, onReset: () => { 屏 = ""; } }));
  expect(屏).toBe(r.text);
  return r.text;
}
const 上下文 = (公海筛选?: Record<string, string>, 页面 = 公海筛选 ? "公海" : undefined) => ({ userId: 我, userName: 我, b, recordOffset: 0, proposals: [], 页面, 公海筛选 }) as unknown as ToolContext;
type 答 = { summary: string; data: { total: number; 总数: number; rows: { label: string; value: number }[]; customers: { name?: string }[]; error?: string } };
const 跑 = (名: string, 参: Record<string, unknown>, ctx: ToolContext) => 以谁的身份(我, () => TOOLS.find((t) => t.name === 名)!.run(参, ctx)) as unknown as Promise<答>;

const 按阶段 = { name: "query_records", args: { 表: "项目", 条件: [{ 字段: "阶段", 运算: "等于", 值: "商机" }] } };
it.each([
  ["查项目 0 条、换成固定话", 按阶段, "没有。", 1],
  ["头一句带看不到但给了数", { name: "query_metric", args: { metric: "contract_amount" } }, "这个月一共 5 单、120 万，另有同事的业绩看不到。", 1],
  ["带条件列公海项目", { name: "list_projects", args: { pooled: true, phase: "商机" } }, "公海里没有。", 1],
  ["只按名字列公海项目：名字列出来就不补，真没有才说看得到的范围里没有（T-1153）", { name: "list_projects", args: { pooled: true, keyword: "华东三" } }, "查过了。", 0],
  ["整段只说看不到", { name: "query_metric", args: { metric: "contract_amount" } }, "这个我看不到，没法回答。", 0],
] as const)("有、没有别线项目，末尾一样：%s", async (_n, 调, 话, 几句) => {
  const 没有 = await 问X([调], 话);
  await 放别线();
  const 有 = await 问X([调], 话);
  // 按名字列出来的那个名字是唯一能区分有没有别线的地方；没列出任何名字时固定补「按名字没查到」那句（T-1153）
  expect(没有).toBe(调.name === "list_projects" && "keyword" in 调.args ? `${有}\n\n${别线没找到句}` : 有);
  expect(有.split(别线公海没算句).length - 1).toBe(几句);
});
it("拒答：说了看不到，而且没给数字、没给名单", () => {
  for (const s of ["这个我看不到，没法回答。", "抱歉，那几笔您看不到。", "您没有查看权限，这个看不到。", "公海里有没有商机项目，我看不到。", "我没有办法，没法回答。"]) expect.soft(是拒答(s), s).toBe(true);
  for (const s of ["一共 5 单，别的看不到。", "有三个，别的看不到。", "- 华东\n别的看不到", "签得最多的是编造甲，别人的看不到。", "公海里没有。",
    "公海里没找到商机阶段的项目，也可能没有权限看，无法区分。", "有的，公海里有商机项目，不过原负责人看不到。", "没有，也可能是我看不到。"]) expect.soft(是拒答(s, new Set(["编造甲"])), s).toBe(false);
});

it("公海页没筛、只有认不出的筛选，带词或条件问：不出别线客户，也不算进数", async () => {
  await 放别线();
  for (const f of [{}, { 怪参数: "x" }] as Record<string, string>[]) for (const 参 of [{ query: "华东三" }, { query: "华东" }, { scope: "pool", query: "华东" }, { scope: "pool", followStatus: "已试听" }, { query: "华东", hist: true }]) {
    const r = await 跑("search_customers", 参, 上下文(f)), 说 = JSON.stringify([f, 参]);
    expect.soft(r.data.customers.map((c) => c.name), 说).not.toContain("编造华东三");
    expect.soft(r.summary, 说).not.toContain("别业务线");
    expect.soft(r.data.total, 说).toBe(r.data.customers.length);
  }
  // 首页按名字问照旧只给名
  expect((await 跑("search_customers", { scope: "pool", query: "华东三" }, 上下文())).data.customers.map((c) => c.name)).toEqual(["编造华东三"]);
});

it("公海页搜空后去别的表找：对上别线公海客户的联系人，也不出那位客户；按联系人姓名首页也不出（T-1153）", async () => {
  await 放别线();
  const 别 = await prisma.customer.findFirstOrThrow({ where: { name: "编造华东三" } }), 本 = await prisma.customer.findFirstOrThrow({ where: { name: "编造华东一" } });
  await prisma.contact.create({ data: { name: "编造联系人丙", phone: "", customerId: 别.id } });
  await prisma.contact.create({ data: { name: "编造联系人丁", phone: "", customerId: 本.id } });
  for (const f of [{}, { attr: "订单池" }] as Record<string, string>[]) for (const 参 of [{ query: "联系人丙" }, { scope: "pool", query: "联系人丙" }, { scope: "mine", query: "联系人丙" }]) {
    const 全 = JSON.stringify(await 跑("search_customers", 参, 上下文(f)));
    expect.soft(全, JSON.stringify([f, 参])).not.toContain("华东三");
    expect.soft(全, JSON.stringify([f, 参])).not.toContain(别.id);
  }
  expect.soft(JSON.stringify(await 跑("search_customers", { scope: "pool", query: "联系人丁" }, 上下文({})))).toContain("编造华东一");
  for (const [名, 参] of [["search_customers", { query: "联系人丙" }], ["find_person", { name: "联系人丙" }]] as const) expect.soft(JSON.stringify(await 跑(名, 参, 上下文())), 名).not.toContain("华东三");
});

it("停在公海页问别的数：和首页一样；说了按这一页才套", async () => {
  const f = { attr: "订单池" };
  const 几问 = [["query_metric", { metric: "customers_count" }], ["query_metric", { metric: "contract_count", groupBy: "sales" }], ["query_records", { 表: "项目", 只计数: true }], ["query_records", { 表: "渠道", 只计数: true }], ["query_records", { 表: "组织成员", 只计数: true }]] as const;
  for (const [名, 参] of 几问) {
    const 页 = await 跑(名, 参, 上下文(f)), 首 = await 跑(名, 参, 上下文());
    expect.soft(页, JSON.stringify(参)).toEqual({ ...首, data: { ...首.data, 没按这一页: "算的是全部，没按这一页" } });
    expect.soft(await 跑(名, 参, 上下文({})), JSON.stringify(参)).toEqual(首); // 页面没筛：不用说
    if (名 === "query_metric") expect.soft(首.data.rows.length, JSON.stringify(参)).toBe(1); // 首页真有数，不是两边都空
    expect.soft(页.data.error, JSON.stringify(参)).toBeUndefined();
  }
  expect.soft(读页.行数).toEqual([]);
  const 本页 = await 跑("query_metric", { metric: "customers_count", 按本页: true }, 上下文(f));
  expect.soft(本页.data.rows[0]?.value).toBe(1);
  expect.soft(JSON.stringify(本页)).not.toContain("没按这一页");
  expect.soft(本页.summary).toContain("当前公海页范围");
  expect.soft(本页.summary).not.toContain("当前客户页");
  expect.soft((await 跑("query_records", { 表: "公海", 只计数: true }, 上下文(f))).data.总数).toBe(1);
  expect.soft((await 跑("query_records", { 表: "项目", 只计数: true, 条件: [{ 字段: "进公海时间", 运算: "非空" }] }, 上下文(f))).data.总数).toBe(1);
  expect.soft((await 跑("query_records", { 表: "客户", 只计数: true, 按本页: true }, 上下文(f))).data.总数).toBe(1);
  expect.soft((await 跑("query_records", { 表: "渠道", 只计数: true, 按本页: true }, 上下文(f))).data.error).toContain("按本页");
});
it("明说不按本页：查公海表、按进公海时间查项目都不套，说一句算的是全部", async () => {
  const f = { attr: "订单池" }, 进公海 = [{ 字段: "进公海时间", 运算: "非空" }];
  for (const 参 of [{ 表: "公海", 只计数: true }, { 表: "项目", 只计数: true, 条件: 进公海 }]) {
    const 套 = await 跑("query_records", 参, 上下文(f)), 全 = await 跑("query_records", { ...参, 按本页: false }, 上下文(f));
    expect.soft([套.data.总数, 全.data.总数], 参.表).toEqual([1, 2]);
    expect.soft(JSON.stringify(套), 参.表).not.toContain("没按这一页");
    expect.soft(JSON.stringify(全), 参.表).toContain("算的是全部，没按这一页");
  }
  // 筛选一个都没起作用：另有一句说它没算进来，不再说没按这一页
  expect.soft(JSON.stringify(await 跑("query_records", { 表: "公海", 只计数: true }, 上下文({ 怪参数: "x" })))).not.toContain("没按这一页");
});
it("按本页：两个工具的参数和说明用同一份说法", () => {
  for (const 名 of ["query_metric", "query_records"]) {
    expect.soft(TOOLS.find((t) => t.name === 名)!.args, 名).toContain(按本页说法);
    expect.soft(JSON.stringify(SCHEMAS[名]), 名).toContain(按本页说法);
  }
});
it("问句里说了这一页、页面上：不走直连，留给模型带按本页", () => {
  expect(认意图("这个月谁签得最多")).not.toBeNull();
  for (const q of ["这一页的客户这个月谁签得最多", "页面上这些客户这个月谁签得最多", "这一页有哪些渠道"]) expect.soft(认意图(q), q).toBeNull();
});
it("客户页照旧自动套，不用说按本页", async () => {
  const ctx = { ...上下文(undefined, "客户"), 页面筛选: { keyword: "没有这位" } } as ToolContext;
  const 数 = await 跑("query_metric", { metric: "customers_count" }, ctx);
  expect.soft(数.data.rows[0]?.value ?? 0).toBe(0);
  expect.soft(数.summary).toMatch(/^当前客户页范围 · /);
  expect.soft((await 跑("query_records", { 表: "项目", 只计数: true }, ctx)).data.总数).toBe(0);
  expect.soft((await 跑("query_records", { 表: "渠道", 只计数: true }, ctx)).data.error).toContain("请移除页面上下文");
});

const 三个工具 = async (f: Record<string, string>) => {
  const ctx = 上下文(f); 读页.行数 = [];
  const 错: string[] = [];
  for (const [名, 参] of [["search_customers", {}], ["query_records", { 表: "公海", 只计数: true }], ["query_metric", { metric: "customers_count", 按本页: true }]] as const) await 跑(名, 参, ctx).catch((e: Error) => 错.push(e.message));
  return { 读: 读页.行数, 错 };
};
it("同一问里公海页只读一次；多的先看总数，超过上限不取满 400 行", async () => {
  expect.soft(await 三个工具({ attr: "订单池" })).toEqual({ 读: [30], 错: [] });
  const 造 = async (n: number, 词: string) => {
    await prisma.customer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: `${词}_${i}`, name: `编造${词}${i}`, phone: "", createdAt: 现在, bizLine: "内贸", salesOwnerId: 总 })) });
    await prisma.customerPool.createMany({ data: Array.from({ length: n }, (_, i) => ({ customerId: `${词}_${i}`, userId: 总, reason: "" })) });
  };
  await 造(31, "略多"); await 造(401, "很多");
  expect.soft(await 三个工具({ keyword: "略多" })).toEqual({ 读: [30, 400], 错: [] });
  const 多 = await 三个工具({ keyword: "很多" });
  expect.soft(多.读).toEqual([30]);
  expect.soft(多.错.length).toBe(2);
});
it("页面筛着又带别的条件：藏了几位历史导入的说出来，hist=true 放出来", async () => {
  const c = await prisma.customer.create({ data: { name: "编造华东旧", phone: "", createdAt: 现在, bizLine: "内贸", salesOwnerId: 总, pool: { create: { userId: 总, reason: "" } } } });
  await prisma.project.create({ data: { name: "编造旧项目", customerId: c.id, ownerId: 总, creatorId: 总, phase: "订单", node: "潜客培育", pooledAt: 现在, historyHideAt: 现在 } });
  忘掉企业版范围();
  const f = { keyword: "华东" };
  const 藏 = await 跑("search_customers", { query: "编造" }, 上下文(f)), 放 = await 跑("search_customers", { query: "编造", hist: true }, 上下文(f));
  expect.soft(藏.summary).toContain("不含已隐藏的 1 位");
  expect.soft(藏.data.customers.map((x) => x.name)).toEqual(["编造华东一"]);
  expect.soft(放.data.customers.map((x) => x.name).sort()).toEqual(["编造华东一", "编造华东旧"].sort());
});
