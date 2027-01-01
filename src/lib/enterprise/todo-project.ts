/**
 * 待办 / 跟进计划选填的项目（T-1360，E-1666）。只用来显示，不参与转让和可见规则。
 * 能选的 = 这位客户名下没结束（无结局、不在公海、未删）且我看得到的项目。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 客户页可见项目ids } from "@/lib/enterprise/customer-follow-feed";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 回避豁免, 我回避的公海项目 } from "@/lib/biz-core/pool-owner";
import { 能记售后回访 } from "@/lib/biz-core/follow-needs-project";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 权限组织 } from "@/lib/biz-core/org";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

export const 有项目话 = "有项目";
/** 看不到的项目给页面的固定代号（不给真实编号）；存回来当「不动」 */
export const 看不到代号 = "hidden-project";
export const 项目选错话 = "这个项目不属于这位客户，或已经结束，请重选";

type 我 = { id: string; role?: string };

export async function 可选项目(me: 我, customerId: string): Promise<{ id: string; 名: string }[]> {
  if (!有规矩("首页和外壳")) return [];
  const 可见 = await 客户页可见项目ids(me, customerId);
  if (!可见.size) return [];
  const 们 = await 看全部(() => prisma.project.findMany({
    where: { customerId, deletedAt: null, result: null, ...项目不在公海 },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  }));
  return 们.filter((p) => 可见.has(p.id)).map((p) => ({ id: p.id, 名: p.name }));
}

/**
 * 一批项目里，在各自主客户的客户页上我看得到哪几个：同 customer-follow-feed.ts 客户页可见项目ids 逐位判（只问主客户项目），语句数不随客户数涨（T-1360 计划页几十位客户）。
 * 改 看得到的项目们 / 售后去处 的可见口径要一起改这里。补进来的售后项目这里不按每位 50 个截（一位客户远到不了）
 */
async function 批量可见项目ids(me: { id: string; role?: string }, 项目们: readonly { id: string; customerId: string; ownerId: string; result: string | null }[], 可见 = 看得到的客户): Promise<Set<string>> {
  if (!项目们.length) return new Set();
  // 走带限定的客户端：限定层滤掉的就是看不到
  const 限内 = await 分段查(项目们.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true, ownerId: true, pooledAt: true } }));
  const [看得到, 回避表, org] = await Promise.all([可见(限内.map((p) => p.customerId)), 回避豁免(me).then((免) => (免 ? ([] as string[]) : 我回避的公海项目(prisma, me.id))), 权限组织()]);
  const 回避 = new Set(回避表);
  const 出 = new Set(限内.filter((p) => 露客户(me, p, 看得到) && !回避.has(p.id)).map((p) => p.id));
  // 客户负责人能记售后回访的交付结清项目（别人负责、我没进组）也算看得到
  const 剩 = 项目们.filter((p) => !出.has(p.id) && 是交付(p.result));
  if (!org || !剩.length) return 出;
  const 我的 = await 看全部(() => 分段查([...new Set(剩.map((p) => p.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: me.id, pool: { is: null } }, select: { id: true } })));
  const 我的客户 = new Set(我的.map((c) => c.id));
  const 谁 = { id: me.id, role: me.role ?? "" };
  for (const p of 剩) if (我的客户.has(p.customerId) && 能记售后回访(谁, { ...p, 客户负责人: me.id, 客户在公海: false }, org, null)) 出.add(p.id);
  return 出;
}

type 挂着的 = { id: string; customerId: string; tagProjectId?: string | null };

/**
 * 一批待办 / 计划上显示的项目字（键 = 条的 id）：项目、可见范围都是一批查完。
 * 没选、项目删了或已不在这位客户名下 = 不给；看不到只写「有项目」
 */
export async function 项目字们(me: 我, 条们: readonly 挂着的[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 有的 = 有规矩("首页和外壳") ? 条们.filter((x) => x.tagProjectId) : [];
  if (!有的.length) return 出;
  const 行们 = await 看全部(() => 分段查([...new Set(有的.map((x) => x.tagProjectId!))], (段) => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, customerId: true, ownerId: true, name: true, result: true } })));
  const 项目 = new Map(行们.map((p) => [p.id, p]));
  const 对得上 = 有的.filter((x) => 项目.get(x.tagProjectId!)?.customerId === x.customerId);
  const 可见 = await 批量可见项目ids(me, [...new Set(对得上.map((x) => x.tagProjectId!))].map((id) => 项目.get(id)!));
  for (const x of 对得上) {
    const p = 项目.get(x.tagProjectId!)!;
    出.set(x.id, !可见.has(p.id) ? 有项目话 : p.result ? `${p.name}（已结束）` : p.name);
  }
  return 出;
}

export async function 项目字(me: 我, customerId: string, tagProjectId: string | null | undefined): Promise<string | null> {
  return (await 项目字们(me, [{ id: "", customerId, tagProjectId }])).get("") ?? null;
}

/** 清单行（计划页、首页）：库里带出来的 tagProjectId 换成 项目 那句话，编号不往外给 */
export async function 带项目字<T extends 挂着的>(me: 我, 行们: readonly T[]): Promise<(Omit<T, "tagProjectId"> & { 项目?: string })[]> {
  const 字 = await 项目字们(me, 行们);
  return 行们.map(({ tagProjectId: _编号, ...x }) => ({ ...x, ...(字.has(x.id) ? { 项目: 字.get(x.id)! } : {}) }));
}

/**
 * 保存时定这一格写什么。值 undefined = 不动。
 * 顺带带上的（项目带的）对不上就空着、不拦；人选的对不上就拒。原来就是这个项目（结束了、看不到）照留
 */
export async function 定项目(me: 我, customerId: string, 传: unknown, 原: { customerId: string; tagProjectId: string | null } | null, 项目带的 = false): Promise<{ ok: true; 值: string | null | undefined } | { ok: false; error: string }> {
  if (原 && 原.customerId !== customerId && (传 === undefined || 传 === 原.tagProjectId)) return { ok: true, 值: null };
  if (传 === undefined) return { ok: true, 值: undefined };
  if (传 === null || 传 === "") return { ok: true, 值: null };
  // 代号：本来挂着就不动；新建、换了客户当没选
  if (传 === 看不到代号) return { ok: true, 值: 原 && 原.customerId === customerId ? undefined : null };
  if (原 && 传 === 原.tagProjectId) return { ok: true, 值: undefined };
  if (typeof 传 === "string" && (await 可选项目(me, customerId)).some((p) => p.id === 传)) return { ok: true, 值: 传 };
  return 项目带的 ? { ok: true, 值: null } : { ok: false, error: 项目选错话 };
}
