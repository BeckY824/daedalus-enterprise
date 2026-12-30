/** 录 / 改发票后回给界面的已开票合计和超开提醒。从 proof-db.ts 搬出（T-1056，只为它不再变长） */
import { 范围里的一行 } from "@/lib/request-rows";
import type { Prisma } from "@/generated/prisma";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 口径, 发票合计生效 } from "@/lib/project/proof-switch";
import { 开票分母含算法 } from "@/packs/finance/lib/fee-algo";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 开票超可开票话 } from "@/packs/finance/lib/settle-view";
import { 已开票合计of, 超可开票, type 已开票合计结果 } from "@/lib/project/proof-rules";

const prisma = 包库("财务");

type 项目行 = Parameters<typeof 开票分母含算法>[1] & { invoicedAmount: number | null; currency: string; contractCurrency: string | null };

export async function 发票合计们(tx: { entProjectInvoice: typeof prisma.entProjectInvoice }, p: 项目行): Promise<已开票合计结果> {
  const 全 = await tx.entProjectInvoice.findMany({ where: { projectId: p.id }, select: { amount: true, currency: true, voidedAt: true } });
  return 已开票合计of(p.invoicedAmount, 全.filter((i) => !i.voidedAt), p.contractCurrency || p.currency, 口径.发票录金额, 全.filter((i) => i.voidedAt).length);
}

/** 录 / 改发票后的超开提醒：已开票合计（同币种）超过可开票金额 = 一句话，只提醒、不拦（超开、预开票是有的）；币种对不上、算不出 = 不提 */
export async function 超开提醒(tx: Prisma.TransactionClient, p: 项目行, 合: 已开票合计结果): Promise<{ 提醒?: string }> {
  if (合.来源 !== "发票") return {};
  return 超可开票(合.数, await 开票分母含算法(tx, p, 费用口径of()), 合.币种, p.contractCurrency || p.currency) ? { 提醒: 开票超可开票话 } : {};
}

// ---------------------------------------------------------------- 读已开票合计（给开票页 / 项目详情等读已开票金额的入口）

type 带开票行 = { id: string; invoicedAmount?: number | null; 已开币种?: string | null; currency?: string | null; contractCurrency?: string | null };

/** 一批项目的已开票合计。关着（或不录金额口径）纯内存、不查库；开着一次（分段）查有效发票 */
export async function 已开票合计们of(rows: readonly 带开票行[]): Promise<Map<string, 已开票合计结果>> {
  const 出 = new Map<string, 已开票合计结果>();
  const 币 = (r: 带开票行) => r.contractCurrency || r.currency || null;
  if (!发票合计生效() || !rows.length) {
    for (const r of rows) 出.set(r.id, 已开票合计of(r.invoicedAmount, [], 币(r), 口径.发票录金额));
    return 出;
  }
  const 查 = () => 分段查(rows.map((r) => r.id), (段) => prisma.entProjectInvoice.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, amount: true, currency: true, voidedAt: true } }));
  const 行们 = rows.length === 1 ? await 范围里的一行(prisma, "发票行", rows[0].id, 查) : await 查();
  const 按项目 = new Map<string, { amount: number | null; currency: string }[]>();
  const 作废数 = new Map<string, number>();
  for (const i of 行们) {
    if (i.voidedAt) { 作废数.set(i.projectId, (作废数.get(i.projectId) ?? 0) + 1); continue; }
    (按项目.get(i.projectId) ?? 按项目.set(i.projectId, []).get(i.projectId)!).push(i);
  }
  for (const r of rows) 出.set(r.id, 已开票合计of(r.invoicedAmount, 按项目.get(r.id) ?? [], 币(r), 口径.发票录金额, 作废数.get(r.id) ?? 0));
  return 出;
}

/**
 * AI 通用查询的行（就地改）：有有效发票的项目，invoicedAmount 换成发票合计里「项目币种」那份（和开票页同一个数，币种取合同币种、没有取项目币种），
 * 别的币种另写一列「已开票其他币种」（钱列，创建人只读视图要清，见 agent/tools.ts 创建人钱列）；发票合计不生效时不查库
 */
export async function 换已开票合计(rows: Record<string, unknown>[]): Promise<void> {
  if (!发票合计生效() || !rows.length) return;
  const 币们 = new Map<string, { currency: string | null; contractCurrency: string | null }>();
  for (const x of await 分段查(rows.map((r) => String(r.id)), (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, currency: true, contractCurrency: true } })))) 币们.set(x.id, x);
  const 们 = await 已开票合计们of(rows.map((r) => {
    const 底 = 币们.get(String(r.id));
    const 合同币 = typeof r.contractCurrency === "string" && r.contractCurrency ? r.contractCurrency : 底?.contractCurrency ?? null;
    return { id: String(r.id), invoicedAmount: typeof r.invoicedAmount === "number" ? r.invoicedAmount : null, currency: 底?.currency ?? null, contractCurrency: 合同币 };
  }));
  for (const r of rows) {
    const c = 们.get(String(r.id));
    if (!c || c.来源 !== "发票") continue;
    r.invoicedAmount = c.数;
    const 别 = c.分币种.filter((x) => x.币种 !== c.币种);
    if (别.length) r["已开票其他币种"] = 别;
  }
}

/** 这个项目的已开票金额是不是由发票合计管（发票合计生效且有有效发票）：是 = 合计结果，否 = null（仍是手填数）。结算写入对账用，事务里调 */
export async function 发票已开票合计(tx: { entProjectInvoice: typeof prisma.entProjectInvoice }, p: { id: string; invoicedAmount: number | null; currency?: string | null; contractCurrency?: string | null }): Promise<已开票合计结果 | null> {
  if (!发票合计生效()) return null;
  const 全 = await tx.entProjectInvoice.findMany({ where: { projectId: p.id }, select: { amount: true, currency: true, voidedAt: true } });
  const c = 已开票合计of(p.invoicedAmount, 全.filter((i) => !i.voidedAt), p.contractCurrency || p.currency || null, 口径.发票录金额, 全.filter((i) => i.voidedAt).length);
  return c.来源 === "发票" ? c : null;
}

/**
 * 接读「已开票金额」的入口用：有有效发票的项目，行里的 invoicedAmount 换成发票合计（主币种那份；别的币种用 已开票合计们of 的 分币种），同时带 已开币种（发票合计的币种，和可开票币种比出「币种不同」）。
 * 关着：原数组原样返回（同一个引用），不查库。没有发票的项目原样（仍是手填数）
 */
export async function 改写已开票列<T extends 带开票行>(rows: T[]): Promise<(T & { 已开币种?: string | null })[]> {
  if (!发票合计生效() || !rows.length) return rows;
  const m = await 已开票合计们of(rows);
  return rows.map((r) => {
    const c = m.get(r.id);
    return c && c.来源 === "发票" ? { ...r, invoicedAmount: c.数, 已开币种: c.币种 } : r;
  });
}
