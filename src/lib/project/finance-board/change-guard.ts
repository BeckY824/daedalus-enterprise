/**
 * 改合同的旁路判定和连带提示（T-1056）。服务端专用。
 * 所有能改合同金额的老入口都问这里：总开关开、签订合同已完成、原合计非空、改后金额或币种变了 → 不写，引到「发起变更」。
 */
import type { Prisma } from "@/generated/prisma";
import { 金额 } from "@/lib/currency";
import { 节点序号 } from "../nodes";
import { 企业版字典 } from "../stage-dict";
import { 取项目合同金额, type 合同金额 } from "../contracts";
import { 财务板块开着 } from "./switch";
import { 只取合同格, type 项目合同格 } from "@/lib/project/order-amount";
import { 算一份, 分, 元, type 到账, type 币额 } from "./money";

export const 要走改合同话 = "签订合同已经完成，改合同金额要走「发起变更」（财务同意、传签好件后生效）";
/** 首页 AI 的系统提示里加的一句；总开关关着是空串 */
export const AI改合同提示 = (): string => (财务板块开着() ? "\n- 「签订合同」完成以后，合同金额和币种你改不了，要请人到项目页走「发起变更」" : "");

/** 原来 0 元、没有合同记录的单，改的人不能补录时回这句（发起变更不认 0） */
export const 零单补录话 = "这一单原来是 0，请项目负责人或系统管理员补录";
export const 丢单话 = "项目已经丢单，不能改合同";
export const 丢了 = (p: { result: string | null }) => p.result === "丢单" || p.result === "线索流失";

/** 「签订合同」这一步完成没有（首份合同和这之前改金额都不算改合同） */
export const 签订合同已完成 = (p: { phase: string; node: string }): boolean => 节点序号(p, 企业版字典) > 节点序号({ phase: "商机", node: "签订合同" }, 企业版字典);

const 一样 = (c: 合同金额) => JSON.stringify([c.币种, c.数, c.分币种.map((x) => `${x.币种} ${x.数}`).sort()]);
/** 改前改后合同合计一分没变（0 元补充协议）：不用提醒、不作废「收齐」、不调付款阶段 */
export const 钱没变 = (原: 合同金额, 后: 合同金额): boolean => 一样(原) === 一样(后);
export const 要走改合同 = (p: { phase: string; node: string }, 原: 合同金额, 后: 合同金额): boolean =>
  财务板块开着() && 签订合同已完成(p) && 原.数 != null && 一样(原) !== 一样(后);

/** 改项目上那一格合同金额 / 币种的入口用：这次没带这两格（传了 = false）不判。要拦回那句话。可补零 = 改的人是项目负责人或系统管理员（只有项目页这条路传） */
export const 项目钱要走改合同 = (p: { phase: string; node: string; currency: string; result?: string | null } & 项目合同格, 后: 项目合同格, 传了: boolean, 可补零 = false): string | null =>
  传了 && !(可补零 && 是补零(p, 后)) && 要走改合同(p, 取项目合同金额(p), 取项目合同金额({ ...p, ...只取合同格(后) })) ? 拒补话(p, 后.contractAmount) : null;

const 零改正 = (p: 项目合同格, 后: number | null | undefined) => p.contractAmount === 0 && (后 ?? 0) > 0;
/** 要拦时回哪句：丢单的 0 元单想补成正数，和发起变更拒它同一句 */
export const 拒补话 = (p: 项目合同格 & { result?: string | null }, 后: number | null | undefined): string => (零改正(p, 后) && 丢了({ result: p.result ?? null }) ? 丢单话 : 要走改合同话);

/** 已签单合同金额是 0 走不了改合同（发起变更不认 0）：直接从 0 改成正数放行一次，改完再改照旧走变更。丢单、已结束的不放 */
export const 是补零 = (p: { phase: string; node: string; result?: string | null } & 项目合同格, 后: 项目合同格): boolean =>
  财务板块开着() && 签订合同已完成(p) && !p.result && 零改正(p, 后.contractAmount);
/** 财务核过取消的单不补零。只有 0 元单才查库 */
export const 取消不补零 = async (db: Pick<Prisma.TransactionClient, "entProjectFinance">, p: { id: string } & 项目合同格): Promise<boolean> =>
  p.contractAmount === 0 && (await db.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { cancelStatus: true } }))?.cancelStatus === "已核";
/** 合同金额原来没填、直接在项目上填成正数：付款阶段要和补零一样跟着调 */
export const 是新填 = (p: 项目合同格, 后: 项目合同格): boolean => p.contractAmount == null && (后.contractAmount ?? 0) > 0;
export const 记补零 = (tx: Pick<Prisma.TransactionClient, "auditLog">, me: { id: string; name?: string }, p: { id: string; name: string }) =>
  tx.auditLog.create({ data: { userId: me.id, userName: me.name ?? "", action: "contract-zero-fill", entity: "Project", entityId: p.id, summary: `合同金额原来是 0，没走改合同直接改成了正数（${p.name}）`, detail: JSON.stringify({ 金额: "已隐藏" }) } });

const 币额们 = (c: 合同金额): 币额[] => c.分币种.map((x) => ({ 币种: x.币种, 分: 分(x.数) }));
const 记一笔 = (id: string, 币种: string, 金额分: number, 汇率: number | null = null): 到账 => ({ id, 币种, 金额分, 汇率, 已确认: true, 时刻: 0 });

/** 连带提示那几句换成不带金额的短话，给通知用（通知正文不带金额）；缺汇率时多没多收还不知道，只说要核 */
export const 跟着办的事 = (话: readonly string[]): string[] =>
  ([["多收了", "多收的钱要退"], ["缺汇率", "缺汇率，要核多没多收"], ["发票", "发票要作废重开"], ["提成", "提成要补差"]] as const).flatMap(([词, 事]) => (话.some((h) => h.includes(词)) ? [事] : []));

export const 看不全提示 = "改完以后有要跟着办的事（退款、发票或提成），请看得到这个项目的人核对";

/** 合同改了以后要人跟着办的事（只提示，不动账）：多收了要退款、多开了票要作废重开、已固定的提成差多少。加减都走 money.ts */
export async function 连带提示(tx: Prisma.TransactionClient, projectId: string, 原: 合同金额, 后: 合同金额): Promise<string[]> {
  if (钱没变(原, 后)) return [];
  const 应收 = 币额们(后), 话: string[] = [];
  const 收 = await tx.entProjectPayment.findMany({ where: { projectId, confirmedAt: { not: null } } });
  const 退 = await tx.entRefund.findMany({ where: { projectId, status: "已确认" } });
  const 汇 = await tx.entProjectFx.findMany({ where: { projectId } });
  const 款 = 算一份({
    应收, 赢单汇率: Object.fromEntries(汇.map((x) => [x.currency, x.rate])),
    到账们: 收.map((x) => 记一笔(x.id, x.currency, 分(x.amount), x.fxRate)),
    退款们: 退.map((x) => ({ paymentId: x.paymentId, 金额分: 分(x.amount), 币种: x.currency, 已确认: true })),
  });
  if (款.要点收齐 && 款.缺汇率.length) 话.push("缺汇率，没折算：改完以后多没多收，请财务核对");
  else if (款.要点收齐) {
    if (款.人民币 && 款.人民币.预收 > 0) 话.push(`改完以后合同金额比已收的少，折人民币多收了约 ${金额(元(款.人民币.预收), "CNY")}，要走退款`);
  } else for (const r of 款.按币) if (r.预收 > 0) 话.push(`改完以后合同金额比已收的少，多收了 ${金额(元(r.预收), r.币种)}，要走退款`);

  const p = await tx.project.findUnique({ where: { id: projectId }, select: { invoicedAmount: true } });
  const 票 = await tx.entProjectInvoice.findMany({ where: { projectId, voidedAt: null } });
  const 开了 = 票.length ? 票.flatMap((x) => (x.amount == null ? [] : [记一笔(x.id, x.currency, 分(x.amount))])) : p?.invoicedAmount && 原.币种 ? [记一笔("票", 原.币种, 分(p.invoicedAmount))] : [];
  const 合同币 = new Set([...原.分币种, ...后.分币种].map((x) => x.币种));
  for (const r of 算一份({ 应收, 到账们: 开了, 退款们: [], 赢单汇率: {} }).按币) if (r.预收 > 0 && 合同币.has(r.币种)) 话.push(`改完以后合同金额比已开的票少 ${金额(元(r.预收), r.币种)}，要把发票作废重开`);

  if ((await tx.entCommission.findUnique({ where: { projectId }, select: { fixedAt: true } }))?.fixedAt) {
    const 差 = 算一份({ 应收, 到账们: 币额们(原).map((x) => 记一笔(x.币种, x.币种, x.分)), 退款们: [], 赢单汇率: {} }).按币
      .flatMap((r) => (r.余额 > 0 ? [`多了 ${金额(元(r.余额), r.币种)}`] : r.预收 > 0 ? [`少了 ${金额(元(r.预收), r.币种)}`] : []));
    if (差.length) 话.push(`提成已经固定，这次不跟着改；合同金额${差.join("、")}，要补差请线下处理`);
  }
  return 话;
}

/** 把生效了的这份变更退回去，合同行原来长什么样（算「改了多少」用） */
export function 改前合同们<T extends { id: string; amount: number; currency: string; status: string }>(合同们: T[], c: { kind: string; contractId: string | null; oldAmount: number | null; oldCurrency: string | null }): T[] {
  return 合同们.map((x) => (x.id !== c.contractId ? x : c.kind === "补充协议" ? { ...x, status: "作废" } : { ...x, status: "生效", amount: c.oldAmount ?? x.amount, currency: c.oldCurrency ?? x.currency }));
}

/** 生效以后卡上写的：和生效那一刻同一套算法、按现在的款和票算。提成是生效以后才固定的，已经按新合同算，不提 */
export async function 生效后提示(tx: Prisma.TransactionClient, projectId: string, 原: 合同金额, 现: 合同金额, 生效于: Date | null): Promise<string[]> {
  const 话 = await 连带提示(tx, projectId, 原, 现);
  const 固定 = (await tx.entCommission.findUnique({ where: { projectId }, select: { fixedAt: true } }))?.fixedAt;
  return 固定 && 生效于 && 固定 >= 生效于 ? 话.filter((h) => !h.startsWith("提成")) : 话;
}
