/**
 * 发货 / 签收起算的应收日（T-1637，E-1674 题一 A、E-1703）：指定了第几批按那一批，没指定按最后一批；
 * 交付以后补发的、取消的不算；退回后重发（换货）的顶原来那一批的号，日子仍按原来那张。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分, 拆转抵 } from "@/packs/finance/lib/board/money";
import { 手续费抵 } from "@/packs/finance/lib/board/bank-fee";
import { 换到账, 换退款 } from "@/packs/finance/lib/board/stage-receivable";
import { 换段, 段查, 算应收日 } from "@/packs/finance/lib/board/stage-db";

export const 是发货起算 = (t: string | null | undefined): t is "发货" | "签收" => t === "发货" || t === "签收";

type 单 = { seq: number; status: string; requestedAt: Date | null; returnedAt: Date | null; shippedAt: Date | null; signedAt: Date | null; afterClose?: boolean };
export type 批次 = { 批: number; shippedAt: Date | null; signedAt: Date | null };

export function 排批次(单们: readonly 单[], closedAt: Date | null): 批次[] {
  const 有效 = [...单们].filter((x) => x.status !== "已取消").sort((a, b) => a.seq - b.seq);
  // 提的时候记了 afterClose：交付又改回，补发也不会变成新的一批。没记过的老单按现在的交付时刻认
  const 正 = 有效.filter((x) => !x.afterClose && !(closedAt && x.requestedAt && x.requestedAt > closedAt));
  const 出: (批次 & { 退于: Date | null })[] = [];
  // 正式的一批都没发出（撤回、取消了，另提一张再发）：补的那张就是正式发货，不然没有应收日、催款停掉
  for (const x of 正.some((x) => x.shippedAt) ? 正 : 有效) {
    const 空号 = 出.find((b) => b.退于 && x.requestedAt && x.requestedAt >= b.退于);
    const 值 = { shippedAt: x.shippedAt, signedAt: x.signedAt, 退于: x.returnedAt };
    // 换货不重新起算（E-1703「补发、换货不算」）：原来那张发过、签过的日子不动，没有的才用重发这张的
    if (空号) Object.assign(空号, { ...值, shippedAt: 空号.shippedAt ?? x.shippedAt, signedAt: 空号.signedAt ?? x.signedAt });
    else 出.push({ 批: 出.length + 1, ...值 });
  }
  return 出.map(({ 退于: _, ...b }) => b);
}

/** 这一段从哪一刻起算；那一批还没发（没签收）回 null */
export function 起算时刻(批们: readonly 批次[], 事件: "发货" | "签收", 第几批: number | null): Date | null {
  const 取 = (b: 批次) => (事件 === "发货" ? b.shippedAt : b.signedAt);
  if (第几批 != null) { const b = 批们.find((x) => x.批 === 第几批); return b ? 取(b) : null; }
  return 批们.reduce<Date | null>((末, b) => { const t = 取(b); return t && (!末 || t > 末) ? t : 末; }, null);
}

/** 「发货」「签收」前面写清哪一批 */
export const 起算叫法 = (事件: string, 第几批: number | null | undefined): string => (是发货起算(事件) ? `${第几批 ? `第 ${第几批} 批` : "最后一批"}${事件}` : 事件);

export async function 读批次(tx: Prisma.TransactionClient, projectId: string): Promise<批次[]> {
  return 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { closedAt: true } });
    const 单们 = await tx.entShipment.findMany({ where: { projectId }, select: { seq: true, status: true, requestedAt: true, returnedAt: true, shippedAt: true, signedAt: true, afterClose: true } });
    return 排批次(单们, p?.closedAt ?? null);
  });
}

/** 每段收了多少分：到账冲的，加上财务记的银行手续费补的（和付款阶段卡同一口径） */
export async function 段已收(tx: Prisma.TransactionClient, projectId: string): Promise<Map<string, number>> {
  const 收 = new Map<string, number>();
  for (const a of await tx.entPaymentAlloc.findMany({ where: { projectId }, select: { stageId: true, amount: true } })) 收.set(a.stageId, (收.get(a.stageId) ?? 0) + 分(a.amount));
  const 带费 = await tx.entProjectPayment.findMany({ where: { projectId, bankFee: { not: null }, confirmedAt: { not: null } } });
  if (!带费.length) return 收;
  const 段们 = await 段查(tx, projectId);
  const { 到账们, 退款们 } = 拆转抵(带费.map(换到账), (await tx.entRefund.findMany({ where: { projectId } })).map(换退款));
  // 原来的钱补原来的段、新加的钱补新加的段（同付款阶段卡）；没分过份的都算原来的
  const 键 = (归: string | null | undefined, 币: string) => `${归 === "新加的" ? "新加的" : "原来的"}|${币}`;
  const 组们 = new Map<string, typeof 段们>();
  for (const s of 段们) { const k = 键(s.part, s.currency); 组们.set(k, [...(组们.get(k) ?? []), s]); }
  for (const [k, 组] of 组们) {
    const 款 = 到账们.filter((x) => 键(x.归, x.币种) === k);
    if (款.length) for (const [id, 数] of 手续费抵(组.map(换段), 收, 款, 退款们)) if (组.some((s) => s.id === id)) 收.set(id, 数);
  }
  return 收;
}

/** 这几段里已经收满的 */
export async function 到齐的段(tx: Prisma.TransactionClient, projectId: string, 段们: readonly { id: string; amount: number | null }[]): Promise<Set<string>> {
  const 收 = await 段已收(tx, projectId);
  return new Set(段们.filter((s) => 分(s.amount ?? 0) > 0 && (收.get(s.id) ?? 0) >= 分(s.amount ?? 0)).map((s) => s.id));
}

/**
 * 按现在的发货单重算发货 / 签收起算的段。手填过应收日的应收日不动，到齐的段不动。
 * 撤回 = 撤回已发货时调：手填过、到账冲在上面的整段不动。冲过账的段算不出新日子时留着原来的（清空就不催剩下的钱了），存付款阶段同此。
 */
export async function 重算发货应收在(tx: Prisma.TransactionClient, projectId: string, 撤回 = false): Promise<void> {
  const 段们 = (await tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null }, include: { allocs: { select: { id: true } } } })).filter((s) => 是发货起算(s.triggerEvent));
  if (!段们.length) return;
  const 批们 = await 读批次(tx, projectId), 到齐 = await 到齐的段(tx, projectId, 段们);
  for (const s of 段们) {
    if (到齐.has(s.id) || (撤回 && (s.dueManual || s.allocs.length))) continue;
    const eventAt = 起算时刻(批们, s.triggerEvent as "发货" | "签收", s.shipBatch) ?? (s.allocs.length ? s.eventAt : null);
    const dueAt = s.dueManual ? s.dueAt : eventAt ? 算应收日(eventAt, s.days, s.dayKind) : null;
    if (eventAt?.getTime() === s.eventAt?.getTime() && dueAt?.getTime() === s.dueAt?.getTime()) continue;
    await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { eventAt, dueAt } });
  }
}
