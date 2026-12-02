import type { Prisma } from "@/generated/prisma";
import { 历史成交无合同的, 是历史成交无合同 } from "./system-created";

/**
 * 订单阶段的金额口径（客户 12-01 定）：订单阶段一律以「合同金额」contractAmount 为准（币种用合同币种 contractCurrency），
 * 合同金额为空才用「金额」amount（和它的币种 currency）；商机、线索阶段仍用 amount。
 * 看板各列合计、数据页（阶段分布、成功交付金额、按人）、渠道统计（累计成交）、项目提成的成交金额都走这里，口径只写这一处。
 * 业绩报表不走这里（它只认「商机 → 订单」那一批，保持原口径）。
 *
 * 取舍：合同金额只认「空（null）」才退回金额，0 算填了；合同币种空（老数据只填了金额）时币种退回项目币种 currency。
 */
export type 带金额的项目 = { phase: string; amount: number; currency: string; contractAmount?: number | null; contractCurrency?: string | null; source?: string | null };

/** 订单展示金额(项目) → 这个项目现在算多少钱、什么币种 */
export function 订单展示金额(p: 带金额的项目): { 数: number; 币种: string } {
  if (p.phase === "订单" && p.contractAmount != null) return { 数: p.contractAmount, 币种: p.contractCurrency || p.currency };
  return { 数: p.amount, 币种: p.currency };
}

/**
 * 「合计」用的金额：同 订单展示金额，只是「历史成交・无合同」的单记 0（E-672 第四节，system-created.ts 历史成交无合同来源）。
 * 个数照旧算；单个项目自己的金额栏（卡片、列表、详情）仍用 订单展示金额。凡是把金额加起来的地方（列头、数据页、渠道统计累计成交）用这个
 */
export function 合计金额(p: 带金额的项目): { 数: number; 币种: string } {
  const 钱 = 订单展示金额(p);
  return 是历史成交无合同(p) ? { 数: 0, 币种: 钱.币种 } : 钱;
}

/** 取这两列就够订单展示金额用（select 里展开） */
export const 订单金额列 = { phase: true, amount: true, currency: true, contractAmount: true, contractCurrency: true } as const;
/** 合计用（合计金额）还要多取来源 */
export const 合计金额列 = { ...订单金额列, source: true } as const;

/** 库里等价条件：订单阶段、合同金额有值（这批取合同金额 + 合同币种） */
export const 订单取合同条件: Prisma.ProjectWhereInput = { phase: "订单", contractAmount: { not: null } };
/** 库里等价条件：其余的（取金额 + 币种） */
export const 订单不取合同条件: Prisma.ProjectWhereInput = { NOT: { phase: "订单", contractAmount: { not: null } } };

/**
 * 库里等价条件：展示金额 > 0 且展示币种不是 币（数据页「外币」个数用）。
 * 合同币种空时币种退回项目币种，所以拆成「合同币种有值 / 空」两支
 */
export function 展示外币条件(币: string): Prisma.ProjectWhereInput {
  return {
    OR: [
      { AND: [订单不取合同条件, { currency: { not: 币 }, amount: { gt: 0 } }] },
      { AND: [订单取合同条件, { contractAmount: { gt: 0 } }, { OR: [{ contractCurrency: { not: null, notIn: [币, ""] } }, { contractCurrency: { in: [""] }, currency: { not: 币 } }, { contractCurrency: null, currency: { not: 币 } }] }] },
    ],
  };
}

type 分组行<K extends string> = { [P in K]: P extends "currency" ? string : unknown } & { currency: string; _count: { _all: number }; _sum: { amount: number }; 无合同?: number };

/**
 * 按展示金额分组合计（SQL 侧等价表达）：groupBy 没法写 coalesce，就拆两句——
 *   ① 不取合同那批：by（含 currency）、合计 amount；
 *   ② 订单且合同金额有值那批：by 再带 contractCurrency、合计 contractAmount，币种换成合同币种（空退回 currency）；
 * 两句按 by 的键合并（币种已是展示币种），个数相加。by 必须含 "currency"，别的键随意（phase / node / result / ownerId …）。
 * where 原样套在两句上（Prisma 条件，外面已经把范围限好）。返回的每组：by 的各键 + _count._all + _sum.amount（展示金额合计）。
 */
export async function 按展示金额分组<K extends string>(
  db: { project: unknown },
  where: Prisma.ProjectWhereInput,
  by: readonly K[],
): Promise<分组行<K>[]> {
  const proj = db.project as { groupBy: (a: unknown) => Promise<Record<string, unknown>[]> };
  // ① 里排掉「历史成交・无合同」的单（金额不进合计）；它们由 ③ 单独数个数并回同一组、金额记 0，另记 无合同 个数给列头悬停用
  const [一, 二, 三] = await Promise.all([
    proj.groupBy({ by: [...by], where: { AND: [where, 订单不取合同条件, { NOT: 历史成交无合同的 }] }, _count: { _all: true }, _sum: { amount: true } }),
    proj.groupBy({ by: [...by, "contractCurrency"], where: { AND: [where, 订单取合同条件] }, _count: { _all: true }, _sum: { contractAmount: true } }),
    proj.groupBy({ by: [...by], where: { AND: [where, 历史成交无合同的] }, _count: { _all: true } }),
  ]);
  const 出 = new Map<string, 分组行<K>>();
  const 并 = (行: Record<string, unknown>, 币种: string, 个: number, 钱: number, 无合同 = 0) => {
    const 键值: Record<string, unknown> = {};
    for (const k of by) 键值[k] = k === "currency" ? 币种 : 行[k];
    const key = JSON.stringify(by.map((k) => 键值[k]));
    const 有 = 出.get(key) as 分组行<K> | undefined;
    if (有) { 有._count._all += 个; 有._sum.amount += 钱; if (无合同) 有.无合同 = (有.无合同 ?? 0) + 无合同; return; }
    出.set(key, { ...键值, _count: { _all: 个 }, _sum: { amount: 钱 }, ...(无合同 ? { 无合同 } : {}) } as unknown as 分组行<K>);
  };
  for (const r of 一) 并(r, r.currency as string, (r._count as { _all: number })._all, ((r._sum as { amount: number | null }).amount) ?? 0);
  for (const r of 二) 并(r, ((r.contractCurrency as string | null) || (r.currency as string)), (r._count as { _all: number })._all, ((r._sum as { contractAmount: number | null }).contractAmount) ?? 0);
  for (const r of 三) 并(r, r.currency as string, (r._count as { _all: number })._all, 0, (r._count as { _all: number })._all);
  return [...出.values()];
}

/**
 * 按展示金额分组，同时数每组里「金额待核」的单数（Project.amountPending，E-658 二：待核单照旧计入合计，只是要看得出来）。
 * 同样两句 groupBy（by 里多带 amountPending，再合回 by 的键），不多查询。每组多一个 待核（个数）
 */
export async function 按展示金额分组含待核<K extends string>(
  db: { project: unknown },
  where: Prisma.ProjectWhereInput,
  by: readonly K[],
): Promise<(分组行<K> & { 待核: number })[]> {
  const 细 = await 按展示金额分组(db, where, [...by, "amountPending"] as const);
  const 出 = new Map<string, 分组行<K> & { 待核: number }>();
  for (const g of 细 as unknown as (分组行<K> & { amountPending: boolean })[]) {
    const key = JSON.stringify(by.map((k) => (g as Record<string, unknown>)[k]));
    const 有 = 出.get(key);
    const 待 = g.amountPending ? g._count._all : 0;
    if (有) { 有._count._all += g._count._all; 有._sum.amount += g._sum.amount; 有.待核 += 待; if (g.无合同) 有.无合同 = (有.无合同 ?? 0) + g.无合同; continue; }
    const { amountPending: _略, ...余 } = g;
    出.set(key, { ...余, _count: { _all: g._count._all }, _sum: { amount: g._sum.amount }, 待核: 待, ...(g.无合同 ? { 无合同: g.无合同 } : {}) } as unknown as 分组行<K> & { 待核: number });
  }
  return [...出.values()];
}
