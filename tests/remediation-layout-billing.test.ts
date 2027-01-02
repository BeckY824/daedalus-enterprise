import "./helpers/ent-off"; // 照没开企业版写的
import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ queries: [] as string[], business: {} as Record<string, unknown> }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "qa", name: "QA", role: "ADMIN" }) }));
vi.mock("@/lib/prisma", () => { const prisma = { customer: { count: async () => {state.queries.push("customer");return 1} }, opportunity: { count: async () => {state.queries.push("opportunity");return 1} } }; return { prisma, defaultClient: prisma }; });
// 左栏两个角标走 lib/biz-core/scope-sql.ts（带范围时裸 SQL 数，10-28 企业版 P1）
vi.mock("@/lib/biz-core/scope-sql", () => ({ 看得到的客户数: async () => {state.queries.push("customer");return 1} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/research/ent-switch", () => ({ 客户背调开着: async () => false }));
vi.mock("@/lib/enterprise/favorites", () => ({ 读项目收藏: async () => {state.queries.push("project-favorites");return []} }));
vi.mock("@/lib/enterprise/reminders-db", () => ({ 取提醒项: async () => [], 数提醒: async () => ({ 逾期: 0, 今天: 0 }), 数角标: async () => ({ 逾期: 0, 今天: 0, 通知未读: undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => state.business }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false, listModelOptions: async () => [] }));
vi.mock("@/lib/ai-meter", () => ({ 读AI计次: async () => ({}), 不计次: {} }));
// 只换这一个，其余用真的：查重 SQL 从这里取函数，整份换空壳会在引入时就报错（第 9 趟全套红过）
vi.mock("@/lib/biz-core/phone-dedupe", async (原) => ({ ...(await 原<object>()), 记下分机留存起: async () => {} }));
// 左栏「开票」入口按 能用开票列表 算（E-593），要读组织名单；这条测试只管计数，桩掉它
vi.mock("@/lib/project/invoice-list", () => ({ 能用开票列表: async () => false }));
// 企业版首页背调入口要读组织权限（layout 11-12 起），这条只数左栏的查询，不管它
// 视图切换菜单要读组织名单，这条不管它
vi.mock("@/lib/enterprise/view-as-menu", async (原) => ({ ...(await 原<object>()), 读视图名单: async () => null }));
vi.mock("@/lib/biz-core/org", async (原) => ({ ...(await 原<object>()), 权限组织: async () => null, 读组织: async () => ({ 成员: new Map(), 部门: new Map() }) }));
vi.mock("@/lib/research/ent-store", () => ({ 能首页背调: () => true }));
vi.mock("@/lib/enterprise/receive-create-ui", () => ({ 自建会被拦: async () => false, 自建提前话: async () => null }));
vi.mock("@/lib/enterprise/notify", () => ({ 未读通知数: async () => 0 }));
const AppShell = vi.hoisted(() => () => null);
vi.mock("@/components/AppShell", () => ({ default: AppShell }));
vi.mock("@/components/AiCost", () => ({ AiMeterProvider: () => null }));
vi.mock("@/lib/business-client", () => ({ BusinessProvider: () => null }));
import AppLayout from "@/app/(app)/layout";
/** 按类型找 AppShell，不按层数：layout 外面多包一层 Provider 不该让这条测试红（10-24 背调入口那层） */
type 节点 = { type?: unknown; props?: { children?: unknown; [k: string]: unknown } };
function 找壳(n: unknown): Record<string, unknown> | null {
  if (!n || typeof n !== "object") return null;
  if (Array.isArray(n)) { for (const c of n) { const r = 找壳(c); if (r) return r; } return null; }
  const e = n as 节点;
  if (e.type === AppShell) return e.props ?? null;
  return 找壳(e.props?.children);
}
afterEach(() => { vi.unstubAllEnvs(); });
it("H-098 真实layout：业务时区是北京", async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const layout = await AppLayout({ children: null, pane: null, modal: null });
  expect(layout.props.children.props.timeZone).toBe("Asia/Shanghai");
});

it("L-112 每次布局只加载一次实际用于侧栏的计数与收藏",async()=>{
 state.queries=[];const layout=await AppLayout({children:null,pane:null,modal:null});
 expect(state.queries.sort()).toEqual(["customer"]);
 const props=找壳(layout)!;
 // 11-26 起 layout 不等这个数：传的是 Promise，壳先出、数到了再填（components/LateCount.tsx）
 const 计数=props.计数 as Record<string,unknown>;expect(计数["/customers"]).toBeInstanceOf(Promise);expect(await 计数["/customers"]).toBe(1);expect("收藏" in props).toBe(false);
 expect(props.要跟).toBeInstanceOf(Promise);expect(await props.要跟).toEqual({逾期:0,今天:0});
});

it("企业版项目模式左栏不画商机，也就不数；客户总数左栏不摆（AppShell 10-30），layout 也不数（11-26，客户页自己数）", async () => {
  state.queries = []; state.business = { projectMode: true }; vi.stubEnv("CRM_ENTERPRISE", "1");
  try {
    const layout = await AppLayout({ children: null, pane: null, modal: null });
    expect(state.queries.sort()).toEqual(["project-favorites"]);
    expect(找壳(layout)?.计数).toBeUndefined();
  } finally { state.business = {}; }
});
