/**
 * 权限不变量（T-1403）：固定种子随机挑人、挑入口做动作，每步后核权限。红了按打出来的种子和步骤复现。测试数据都是编的。
 * 动作都走产品入口，不直接写库改状态；被产品拒绝的动作算正常，跳过继续。PERM_ROUNDS 放大组数。
 * 「看不到」只认有把握的几种（见 一定看不到），说不准的组合不断言。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => { if (!mocks.user) throw new Error("REDIRECT:/login"); return mocks.user; },
  getCurrentUser: async () => mocks.user,
}));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 备好原因 } from "@/lib/project/blocker";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import CustomersPage from "@/app/(app)/customers/page";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { patchCustomer } from "@/app/(app)/customers/actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 确认回款Action } from "@/packs/finance/ui/projects/id/proof-actions";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

type 人 = NonNullable<typeof mocks.user>;
type 客 = { key: string; id: string; 名: string; 号: string; 额: number; 主: string; 线: string; 公海: boolean; 删了: boolean; projectId: string; paymentId: string };

const 组数 = Number(process.env.PERM_ROUNDS) || 30;
const 步数 = 12;
const 现在 = new Date(1_900_000_000_000);
const 人们: Record<string, 人> = {};
let 客们: 客[] = [];
let 序 = 0;

const 造人 = async (key: string, bizRole: string, line: string | null, managerId: string | null = null) => {
  const role = bizRole === "director" ? "ADMIN" : "SALES";
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `员${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, managerId } });
  return (人们[key] = { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null });
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

async function 建客户(key: string, 主: string, 线: string): Promise<客> {
  序 += 1;
  const 名 = `编户${key}甲${序}`, 号 = `1390000${String(序).padStart(4, "0")}`, 额 = 7_130_000 + 序 * 137;
  const owner = 人们[主].id;
  const c = await prisma.customer.create({ data: { name: 名, phone: 号, salesOwnerId: owner, contacts: { create: { name: `联${序}`, phone: 号, isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: `编项${key}乙${序}`, customerId: c.id, ownerId: owner, creatorId: owner, ...(key.startsWith("海") ? { phase: "线索", node: "潜客培育" } : { phase: "订单", node: "合同签订" }) } }); // 订单阶段的进不了公海
  await prisma.entProjectContract.create({ data: { projectId: p.id, amount: 额, currency: "CNY", status: "生效", createdById: owner } });
  const pay = await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 额, currency: "CNY", paidAt: 现在 } });
  return { key, id: c.id, 名, 号, 额, 主, 线, 公海: false, 删了: false, projectId: p.id, paymentId: pay.id };
}

/** 客户造成公海 / 已删：走产品入口 */
async function 造状态() {
  const { 放进公海 } = await import("@/app/(app)/customers/pool-actions");
  const { deleteCustomers } = await import("@/app/(app)/customers/actions");
  for (const c of 客们.filter((x) => x.key.startsWith("海"))) {
    const 果 = await 以(人们[c.主], () => 放进公海([c.id], "线索质量不达标"));
    忘掉企业版范围(); mocks.user = null;
    c.公海 = !!(await prisma.customerPool.findUnique({ where: { customerId: c.id } }));
    if (!c.公海) console.log("放进公海没成", JSON.stringify(果));
  }
  const 删 = 客们.find((x) => x.key === "删")!;
  await 以(人们.director, () => deleteCustomers([删.id], "造数"));
  忘掉企业版范围();
  删.删了 = !(await prisma.customer.findFirst({ where: { id: 删.id, deletedAt: null } }));
}

beforeAll(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("director", "director", null);
  await 造人("sales_mgr", "sales_mgr", "内贸");
  await 造人("sales", "sales", "内贸", 人们.sales_mgr.id);
  await 造人("同事", "sales", "内贸");
  await 造人("别线", "sales", "外贸");
  await 造人("admin", "admin", null);
  await 造人("coach", "coach", null);
  await 造人("channel_ops", "channel_ops", "内贸");
  await 造人("marketing_mgr", "marketing_mgr", "内贸");
  await 造人("project_ops", "project_ops", "内贸");
  开票列表财务.add(人们.admin.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(公海按线开关key, true);
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"]) await 写能力开关(k, true);
  清能力缓存();
  invalidateSettingsCache();
  客们 = [];
  for (const [key, 主, 线] of [["本人", "sales", "内贸"], ["同事", "同事", "内贸"], ["别线", "别线", "外贸"], ["海内", "同事", "内贸"], ["海外", "别线", "外贸"], ["删", "同事", "内贸"]] as const) 客们.push(await 建客户(key, 主, 线));
  await 以(人们.director, () => 备好原因()); // 只读角色头一个打开项目会卡在补种子上，不是本单要查的
  await 造状态();
});
beforeEach(() => { mocks.user = null; });
afterAll(async () => { 开票列表财务.delete(人们.admin?.id); vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

/** mulberry32 */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 把返回值（含页面元素的 props、Map、Set）里的字和数全摊出来 */
function 摊开(v: unknown, 已 = new Set<object>(), 出: string[] = []): string {
  if (typeof v === "string" || typeof v === "number") 出.push(String(v));
  else if (v && typeof v === "object" && !已.has(v)) {
    已.add(v);
    if (v instanceof Map || v instanceof Set) for (const x of v) 摊开(x, 已, 出);
    else for (const [k, x] of Object.entries(v)) if (k !== "_owner" && k !== "_store") 摊开(x, 已, 出);
  }
  return 出.join("\n");
}

/** 有把握看不到：删了的谁都看不到；普通销售看不到别人名下的在手客户、别线公海；销售管理看不到外贸线的 */
function 一定看不到(who: string, c: 客): boolean {
  if (c.删了) return true;
  if (who === "sales" || who === "同事" || who === "别线") {
    const 本线 = who === "别线" ? "外贸" : "内贸";
    return c.公海 ? c.线 !== 本线 : c.主 !== who;
  }
  return who === "sales_mgr" && c.线 === "外贸";
}
const 漏了什么 = (文: string, c: 客) => [c.名, c.号, String(c.额), c.额.toLocaleString("en-US")].filter((s) => 文.includes(s));

async function 看列表(who: string) {
  const el = (await 以(人们[who], () => CustomersPage({ searchParams: Promise.resolve({ scope: "visible" }) }))) as unknown as { props: { rows?: { id: string }[]; 仅项目行?: { id: string }[] } };
  return { 文: 摊开(el.props), 行: (el.props.rows ?? []).map((r) => r.id), 有行: Array.isArray(el.props.rows) };
}
/** 打得开 = 不是 404 / 范围外提示 */
const 详情们 = new Map<string, { 开: boolean; 文: string }>(); // 眼下的动作都只读、库不变；加写动作时每步后清掉
async function 看详情(who: string, c: 客): Promise<{ 开: boolean; 文: string }> {
  const 键 = `${who}/${c.id}`, 有 = 详情们.get(键);
  if (有) return 有;
  const r = await 取详情(who, c);
  详情们.set(键, r);
  return r;
}
async function 取详情(who: string, c: 客): Promise<{ 开: boolean; 文: string }> {
  try {
    const el = (await 以(人们[who], () => CustomerPage({ params: Promise.resolve({ id: c.id }), searchParams: Promise.resolve({}) }))) as unknown as { type?: { name?: string }; props?: unknown };
    return { 开: el?.type?.name !== "OutOfCoachScope", 文: 摊开(el?.props) };
  } catch (e) {
    const m = (e as Error).message;
    if (m === "NOT_FOUND" || m.startsWith("REDIRECT:")) return { 开: false, 文: m };
    throw e;
  }
}
async function 搜(who: string, c: 客) {
  return 摊开(await 以(人们[who], () => 全局搜索(c.名)));
}

const 角色们 = ["director", "sales_mgr", "sales", "同事", "别线", "admin", "coach", "channel_ops", "marketing_mgr", "project_ops"];
type 动 = "详情" | "列表" | "搜索" | "项目" | "改客户" | "记沟通" | "确认回款";
const 动们: 动[] = ["详情", "列表", "搜索", "项目", "改客户", "记沟通", "确认回款"];
const 次: Record<string, number> = {};
let 写序 = 0;

async function 走一步(who: string, c: 客, 动: 动, 错: string) {
  const 查 = (文: string, 哪些: 客[]) => {
    // 教练固定看不到完整号码
    if (who === "coach") expect(客们.map((x) => x.号).filter((h) => 文.includes(h)), `${错}：教练看到了完整号码`).toEqual([]);
    // P-公海-21、E-881：别线公海客户员工看得到名称；号码和金额照旧不给
    for (const x of 哪些) if (一定看不到(who, x)) expect(漏了什么(文, x).filter((s) => !(x.公海 && !x.删了 && s === x.名)), `${错}：看不到的「${x.key}」露了原文`).toEqual([]);
  };
  if (动 === "详情") {
    const r = await 看详情(who, c);
    查(r.文, [c]);
  } else if (动 === "列表") {
    const r = await 看列表(who);
    expect(r.有行, `${错}：列表页没给 rows`).toBe(true);
    查(r.文, 客们);
    for (const id of r.行) {
      const x = 客们.find((y) => y.id === id);
      if (x) expect((await 看详情(who, x)).开, `${错}：列表里有「${x.key}」但详情打不开`).toBe(true);
    }
  } else if (动 === "项目") {
    查(摊开(await 以(人们[who], () => 读项目详情(人们[who], c.projectId))), [c]);
  } else if (动 === "搜索") {
    查(await 搜(who, c), [c]);
  } else {
    // 写：一定看不到的、公海里的、删了的谁都写不进；教练只读；回款只有财务名单和系统管理员能确认。被拒 = 库没动、话里不露看不到的客户
    写序 += 1;
    const 字 = `核对备注${写序}`;
    const 库 = () => 以(人们.director, async () => JSON.stringify([
      await prisma.customer.findFirst({ where: { id: c.id }, select: { remark: true, salesOwnerId: true } }),
      await prisma.followUp.count({ where: { customerId: c.id } }),
      await prisma.entProjectPayment.findUnique({ where: { id: c.paymentId }, select: { confirmedAt: true } }),
    ]));
    await prisma.entProjectPayment.update({ where: { id: c.paymentId }, data: { confirmedAt: null, confirmedById: null } });
    const 前 = await 库();
    let r: { ok: boolean; error?: string };
    try {
      r = (await 以(人们[who], async (): Promise<unknown> => 动 === "改客户" ? patchCustomer(c.id, "remark", 字)
        : 动 === "记沟通" ? saveFollowUp({ 提交号: `perm-${写序}`, customerId: c.id, projectId: c.projectId, type: "PHONE", content: `和对方采购电话确认了交期和付款方式，编号${写序}`, status: "已完成", occurredAt: new Date().toISOString(), 附带: { tasks: [] } })
          : 确认回款Action(c.paymentId, "cash"))) as typeof r;
    } catch (e) { r = { ok: false, error: (e as Error).message }; }
    mocks.user = null; 详情们.clear(); 忘掉企业版范围();
    次[`${动}/${r.ok ? "成" : "拒"}`] = (次[`${动}/${r.ok ? "成" : "拒"}`] ?? 0) + 1;
    次[`拒话/${动}/${r.ok ? "" : r.error}`] = 1;
    const 不许 = 一定看不到(who, c) || who === "coach" || c.删了 || (c.公海 && 动 !== "确认回款") || (动 === "确认回款" && who !== "admin" && who !== "director");
    if (不许) expect(r.ok, `${错}：不该写得进`).toBe(false);
    if (!r.ok) {
      expect(await 库(), `${错}：说没成，库却动了（${r.error}）`).toBe(前);
      查(r.error ?? "", 客们);
    } else expect(await 库(), `${错}：说成了，库没动`).not.toBe(前);
  }
}

describe("权限不变量", () => {
  it("造数成立：公海两位进了公海、删的那位删了、看得到的人拿得到原文", async () => {
    expect(客们.filter((c) => c.公海).map((c) => c.key)).toEqual(["海内", "海外"]);
    expect(客们.find((c) => c.key === "删")!.删了).toBe(true);
    const 本 = 客们[0];
    expect(漏了什么((await 看详情("sales", 本)).文, 本)).toContain(本.名);
    expect((await 看列表("sales")).行).toContain(本.id);
    expect(await 搜("sales", 本)).toContain(本.名);
  });

  it(`随机 ${组数} 组：看不到的客户不露原文、列表里的都打得开`, async () => {
    for (let seed = 1; seed <= 组数; seed++) {
      const r = 随机(seed), 挑 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
      const 步: string[] = [];
      for (let i = 0; i < 步数; i++) {
        const who = 挑(角色们), c = 挑(客们), 动 = 挑(动们);
        步.push(`${who}/${动}/${c.key}`);
        await 走一步(who, c, 动, `seed=${seed} 步骤=${步.join(" → ")}`);
      }
    }
    console.log("写的次数", JSON.stringify(次));
    for (const k of ["改客户", "记沟通", "确认回款"]) for (const 果 of ["成", "拒"]) expect(次[`${k}/${果}`] ?? 0, `${k}/${果}`).toBeGreaterThan(0);
  }, 120_000);
});
