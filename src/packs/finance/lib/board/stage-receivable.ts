/**
 * 付款阶段的应收和归份（从 stage-db.ts 分出来，只搬不改）：这一单该收多少、是不是老单、启用后那一份、到账和退款换算。
 * 只读不写。
 */
import { 结算开着 } from "@/lib/project-core/settle-switch"; import { 事务里读 } from "@/lib/pack-read";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 是老单 } from "@/packs/finance/lib/board/order-age";
import { 取新老单时刻 } from "@/packs/finance/lib/board/order-age-db";
import { 取项目合同金额, 减款混币, 有钱的生效 } from "@/lib/project-core/contracts";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 分, 应收of, 拆老单, 算一份, 拆转抵, type 币额, type 到账, type 退款 } from "@/packs/finance/lib/board/money";
import type { 包库型 } from "@/lib/pack-db";
import { 请求内记住 } from "@/lib/request-memo";

type Tx = 包库型<"财务">;

export const 项目列 = { id: true, name: true, ownerId: true, pooledAt: true, deletedAt: true, phase: true, node: true, signDate: true, currency: true, ...合同格列 } as const;

/** 这一单现在该收多少（按币种）和取自哪；行们 null = 没填；"平台单" = 不分阶段。合同全废 = 有过合同行、一份生效的都没有：应收按 0（T-1289） */
export async function 读应收(tx: Tx, projectId: string, 不算结算 = false, 不算减款 = false) {
  const 结算开 = 结算开着() && !不算结算;
  const [p, f, 合同行] = await Promise.all([
    事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { currency: true, ...合同格列, ...(结算开 ? { settleAmount: true, settleCurrency: true, settleStatus: true } : {}) } }),
    tx.entProjectFinance.findUnique({ where: { projectId } }),
    多合同开着() ? 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId }, select: { amount: true, currency: true, status: true } }) : Promise.resolve([]),
  ]);
  if (!p) return null;
  if (f?.platformOrder) return "平台单";
  const 全合同 = 有钱的生效(合同行);
  const 合同们 = 不算减款 ? 全合同.filter((c) => c.amount >= 0) : 全合同;
  const s = p as { settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null };
  const 格 = 取项目合同金额(p).数;
  // 原币们 = 结算前这一单是按哪些币签的
  const 签过 = 全合同.length ? 合同们 : 合同行.filter((c) => c.amount !== 0); // 全作废：按作废掉的那几种币
  const 原币们 = 签过.length ? 签过.map((c) => c.currency) : 格 == null ? [] : [合同格币种(p)];
  const 算 = 应收of({
    取消: f?.cancelStatus ? { 已核: f.cancelStatus === "已核", 留下分: f.cancelKeepAmount == null ? null : 分(f.cancelKeepAmount), 币种: f.cancelKeepCurrency || 合同格币种(p) } : null,
    结算: 结算开 && s.settleStatus === "已确认" ? { 已确认: true, 金额分: s.settleAmount == null ? null : 分(s.settleAmount), 币种: s.settleCurrency || p.currency } : null,
    合同们: 合同们.map((c) => ({ 金额分: 分(c.amount), 币种: c.currency })),
    项目合同金额: 格 == null ? null : { 金额分: 分(格), 币种: 合同格币种(p) },
    订单确认: f?.orderConfirmAt && f.orderAmount != null ? { 金额分: 分(f.orderAmount), 币种: f.orderCurrency || p.currency } : null,
  });
  // 合同作废到重签之间不回落到项目上那格；取消已核、结算已确认的照它们的数
  const 合同全废 = !!合同行.length && !全合同.length && 算.来源 !== "取消" && 算.来源 !== "结算";
  if (合同全废) return { 原币们, 来源: "合同" as const, 混: false, 合同全废, 减币们: new Set<string>(), 行们: [...new Set(原币们)].map((币种) => ({ 币种, 分: 0 })) };
  // 唯一一处规整负数应收：减款和合同不是一种币的旧单当「算不出」并带 混 标记；只剩减款的按 0
  const 数们 = 算.行们?.map((x) => x.分) ?? [], 混 = 减款混币(数们);
  return { 原币们, 来源: 算.来源, 混, 合同全废, 减币们: new Set(全合同.filter((c) => c.amount < 0).map((c) => c.currency)), 行们: 混 ? null : 算.行们?.map((x) => ({ 币种: x.币种, 分: Math.max(0, x.分) })) ?? null };
}

/** 老单（开通前赢单）。一单定了就不再变，进事务前取。详情页几张卡都要，同一次打开只读一遍 */
export const 老单吗 = (projectId: string) =>
  请求内记住(`老单吗:${projectId}`, async () => 是老单((await 取新老单时刻([projectId])).get(projectId)!));

/**
 * 老单的付款阶段只管「启用后」那一份：行们 = 这一份的应收；加过 = 启用后有过加钱的变更（减没了也要把阶段减下来）；
 * 缺汇率 = 结算和变更币种不同、又没有赢单汇率，这一份算不准；历史 = 原来那份的应收；结币 = 结算确认后应收只剩的那个币种
 */
export async function 启用后(tx: Tx, projectId: string, 应收: Exclude<Awaited<ReturnType<typeof 读应收>>, null | "平台单">, 不算减款 = false) {
  const [{ 变, 变更们 }, 汇] = await Promise.all([
    读变更(tx, projectId, 不算减款),
    tx.entProjectFx.findMany({ where: { projectId }, select: { currency: true, rate: true } }),
  ]);
  const 份 = 拆老单({ 应收: 应收.行们, 来源: 应收.来源, 变更们, 到账们: [], 退款们: [], 已取消: 应收.来源 === "取消", 赢单汇率: Object.fromEntries(汇.map((x) => [x.currency, x.rate])) });
  const 历史 = 份.历史未核.应收 ?? [];
  // 原来没填金额：整单数全是打开后加出来的（从没减过、原来那份算出来是 0）。不当 0，原来那份的多收不算
  const 原没填 = !应收.合同全废 && 应收.来源 !== "结算" && 应收.来源 !== "取消" && 历史.every((r) => !r.分) && !变更们.some((r) => r.分 < 0);
  return { 原没填, 历史, 行们: 份.段应收.filter((r) => r.分 > 0), 结币: 应收.来源 === "结算" ? 应收.行们![0].币种 : null, 加过: 变.some((c) => (c.newAmount ?? 0) > (c.oldAmount ?? 0)), 缺汇率: 份.缺汇率.filter((币) => 币 !== "CNY" && !汇.some((x) => x.currency === 币 && x.rate)) };
}

/**
 * 老单启用后又加了钱：原来的、新加的各还欠不欠。登记过的到账都算收了（没确认的也算，免得同一样收两遍），退款只认财务确认过的。
 * 不是这种单（新单、没加过、减没了、平台单、没金额）回 null。老 = 老单吗 的结果
 */
export async function 两份欠款(tx: Tx, projectId: string, 老: boolean): Promise<{ 欠原: boolean; 欠新: boolean } | null> {
  if (!老 || !财务板块开着()) return null;
  const 应收 = await 读应收(tx, projectId);
  if (!应收 || 应收 === "平台单" || !应收.行们) return null;
  const [变, 汇, 到, 退] = await Promise.all([
    读变更(tx, projectId),
    tx.entProjectFx.findMany({ where: { projectId }, select: { currency: true, rate: true } }),
    tx.entProjectPayment.findMany({ where: { projectId } }),
    tx.entRefund.findMany({ where: { projectId } }),
  ]);
  const 赢单汇率 = Object.fromEntries(汇.map((x) => [x.currency, x.rate]));
  // 这里没确认的到账也算收了；转抵只会记在确认过的上面
  const 钱 = 拆转抵(到.map((r) => ({ ...换到账(r), 已确认: true })), 退.map(换退款));
  const 份 = 拆老单({ 应收: 应收.行们, 来源: 应收.来源, 变更们: 变.变更们, 已取消: 应收.来源 === "取消", 赢单汇率, ...钱 });
  if (!份.启用后.应收.some((r) => r.分 > 0)) return null;
  return { 欠原: 欠着(份.历史未核, 赢单汇率), 欠新: 欠着(份.启用后, 赢单汇率) };
}

/** 这一份（应收和它名下的到账、退款）还有没有没收到的；缺汇率折不过来就分币种看 */
export function 欠着(x: { 应收: readonly 币额[] | null; 到账们: readonly 到账[]; 退款们: readonly 退款[] }, 赢单汇率: Readonly<Record<string, number | null>>): boolean {
  const r = 算一份({ ...x, 赢单汇率 });
  return r.人民币 ? r.人民币.余额 > 0 : r.按币.some((b) => b.余额 > 0);
}

export const 换到账 = (r: { id: string; amount: number; currency: string; fxRate: number | null; confirmedAt: Date | null; paidAt: Date; part: string | null; offsetAmount: number | null; bankFee?: number | null }): 到账 =>
  ({ id: r.id, 金额分: 分(r.amount), 币种: r.currency, 汇率: r.fxRate, 已确认: !!r.confirmedAt, 时刻: r.paidAt.getTime(), 归: r.part === "新加的" ? "新加的" : "原来的", 转抵分: 分(r.offsetAmount ?? 0), ...(r.bankFee ? { 费分: 分(r.bankFee) } : {}) });
export const 换退款 = (r: { paymentId: string; amount: number; currency: string; status: string }): 退款 => ({ paymentId: r.paymentId, 金额分: 分(r.amount), 币种: r.currency, 已确认: r.status === "已确认" });

/** 打开以后生效的各次变更，拆成一加一减的币额。不算减款 = 负数的金额（只有减款是负的）当没有 */
export async function 读变更(tx: Tx, projectId: string, 不算减款 = false) {
  const 变 = await tx.entContractChange.findMany({ where: { projectId, status: "已生效" }, select: { oldAmount: true, oldCurrency: true, newAmount: true, newCurrency: true } });
  const 数 = (n: number) => (不算减款 ? Math.max(0, 分(n)) : 分(n));
  const 变更们 = 变.flatMap((c) => [
    ...(c.newAmount == null ? [] : [{ 币种: c.newCurrency!, 分: 数(c.newAmount) }]),
    ...(c.oldAmount == null ? [] : [{ 币种: c.oldCurrency!, 分: -数(c.oldAmount) }]),
  ]);
  return { 变, 变更们 };
}
