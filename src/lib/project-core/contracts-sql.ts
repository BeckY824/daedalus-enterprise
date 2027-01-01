/**
 * 多合同的「SQL 孪生」（金额第二刀 G 单）：看板列头、数据页、渠道统计、AI 的合计走 SQL 聚合（groupBy / count），
 * 聚合写不出「按项目先加合同行」，所以孪生这样拆（和 contracts.ts 的纯函数 合计合同 同口径，只此一处）：
 *   ① 没有合同行的项目：照旧走原来的 groupBy / count，再 AND 上 无合同行条件（库里 NOT EXISTS）——数字和关着时一字不差；
 *   ② 有合同行的项目：一句 findMany（带合同行，不逐行查）取回，在内存里调 合计合同 算出每个币种的合计，再并回 ① 的组。
 *      有合同行的项目只占开着多合同之后建过合同的那一部分（每项目 0–3 份），按两万项目量级一句取回即可（耗时见交回）。
 * 关着：调用方不传「合同开」，一句多的都没有，条件原样返回。
 */
import type { Prisma } from "@/generated/prisma";
import { 合计合同, type 合同金额 } from "./contracts";

/** 项目带着合同行（不论生效 / 作废）：归 ② 算 */
export const 有合同行条件: Prisma.ProjectWhereInput = { entContracts: { some: {} } };
/** 项目一份合同行都没有：归 ① 算 */
export const 无合同行条件: Prisma.ProjectWhereInput = { entContracts: { none: {} } };
/** 按开关：开着 = 无合同行条件，关着 = 空条件（不改查询） */
export function 合同行排除of(开: boolean): Prisma.ProjectWhereInput[] {
  return 开 ? [无合同行条件] : [];
}

const 合同行们列 = { id: true, projectId: true, contractNo: true, kind: true, amount: true, currency: true, status: true } as const;

/** ② 取回的一行：项目上聚合要的那些列 + 合同合计（来源一定是「合同表」） */
export type 带合同的项目行 = Record<string, unknown> & {
  id: string; phase: string; amount: number; currency: string; source: string | null;
  contractAmount: number | null; contractCurrency: string | null; amountPending?: boolean | null;
  settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null;
  合同: 合同金额;
};

/**
 * ② 一句取回「符合 where、且带合同行」的项目，按 by 的键、订单展示金额要的列、结算三列（结算开着时）各取好，
 * 并把 contractAmount / contractCurrency 换成合同合计的主币种那份（别的币种在 合同 里）。
 */
export async function 取带合同的项目们(db: { project: unknown }, where: Prisma.ProjectWhereInput, by: readonly string[], 结算开: boolean): Promise<带合同的项目行[]> {
  const proj = db.project as { findMany: (a: unknown) => Promise<Record<string, unknown>[]> };
  const select = {
    id: true, phase: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, source: true, amountPending: true,
    ...(结算开 ? { settleAmount: true, settleCurrency: true, settleStatus: true } : {}),
    ...Object.fromEntries(by.map((k) => [k, true])),
    // 不在嵌套里 orderBy：Prisma 6.16 父行过千时嵌套关系带 orderBy 会让查询引擎崩（同 channel-stats-db.ts 的说明），取回来再排
    entContracts: { select: { ...合同行们列, createdAt: true } },
  };
  const 行们 = await proj.findMany({ where: { AND: [where, 有合同行条件] }, select });
  return 行们.map((r) => {
    const { entContracts, ...余 } = r as Record<string, unknown> & { entContracts: (Parameters<typeof 合计合同>[0][number] & { createdAt: Date })[] };
    const 排好 = [...entContracts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const 合同 = 合计合同(排好, 余 as { contractAmount?: number | null; contractCurrency?: string | null; currency?: string | null });
    return { ...余, contractAmount: 合同.数, contractCurrency: 合同.币种, 合同 } as 带合同的项目行;
  });
}
