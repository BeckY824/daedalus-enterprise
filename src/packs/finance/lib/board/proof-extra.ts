/**
 * 回款和发票写口多出来的几样（T-1056 界面-11）：到账通知负责人、回单流水号和付款方、流水号查重、
 * 发票的票种税点、一张发票分给几单。服务端专用。总开关由这里或调用方判，关着什么都不做。
 */
import { 读人员, 读项目 } from "@/lib/pack-read";
import { 查一条通知 } from "@/lib/pack-write/notice";
import { 到卡, 金额总览落点 } from "@/lib/project/proof-card";
import { 到账待办 } from "@/packs/finance/lib/board/todo-notice";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { notify } from "@/lib/enterprise/notify";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 分段查 } from "@/lib/sql-chunk";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";
import { 告诉收到过的人 } from "@/packs/finance/lib/board/told-correction";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 权限组织 } from "@/lib/enterprise/org";
import { 附言尾 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";

const prisma = 包库("财务");

const 字 = (v: unknown, 长: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 长) : null);
const 跨单 = <T,>(fn: () => Promise<T>) => 看已删(() => 看全部(fn));
const 项目名列 = { select: { name: true, pooledAt: true, deletedAt: true, customer: { select: { pool: { select: { customerId: true } } } } } } as const;
type 名行 = { name: string; pooledAt: Date | null; customer: { pool: unknown } | null };
export const 单名 = (p: 名行) => 公海名打码(p.name, !!p.pooledAt || !!p.customer?.pool);

// ---------------------------------------------------------------- 回款

/** 回单流水号、付款方（可空）；总开关关着一个都不认 */
export function 回款附加(x: unknown): { receiptNo?: string | null; payerName?: string | null } {
  if (!财务板块开着()) return {};
  const v = (x ?? {}) as { receiptNo?: unknown; payerName?: unknown };
  return { receiptNo: 字(v.receiptNo, 80), payerName: 字(v.payerName, 100) };
}

/** 这些回款里流水号在别处用过的：回款号 → 一句提示。同一笔拆出来的几行不算重；平台结算到账也查 */
export async function 重号话们(paymentIds: readonly string[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!财务板块开着() || !paymentIds.length) return 出;
  const 列 = { id: true, splitFromId: true, receiptNo: true } as const;
  const 我的 = await 分段查(paymentIds, (段) => prisma.entProjectPayment.findMany({ where: { id: { in: 段 }, receiptNo: { not: null } }, select: 列 }));
  if (!我的.length) return 出;
  const 号们 = [...new Set(我的.map((r) => r.receiptNo!))];
  const [别处, 平台] = await 跨单(() => Promise.all([
    分段查(号们, (段) => prisma.entProjectPayment.findMany({ where: { receiptNo: { in: 段 } }, select: { ...列, projectId: true, project: 项目名列 }, orderBy: { createdAt: "asc" } })),
    分段查(号们, (段) => prisma.entPlatformReceipt.findMany({ where: { receiptNo: { in: 段 }, voidedAt: null }, select: { receiptNo: true } })),
  ]));
  const 撞 = 我的.map((r) => ({ r, 们: 别处.filter((o) => o.receiptNo === r.receiptNo && (o.splitFromId ?? o.id) !== (r.splitFromId ?? r.id)) }));
  // 另一单的名字只给打得开它的人：这一查不跨单，走看的人自己的数据范围（回收站里的也打不开）
  const 撞单 = [...new Set(撞.flatMap((x) => x.们.map((o) => o.projectId)))];
  const 打得开 = new Set((await 分段查(撞单, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((p) => p.id));
  for (const { r, 们 } of 撞) {
    const 重 = 们.find((o) => 打得开.has(o.projectId));
    if (重) 出.set(r.id, `流水号在「${单名(重.project)}」用过`);
    else if (们.length) 出.set(r.id, "这个流水号在另一单用过");
    else if (平台.some((o) => o.receiptNo === r.receiptNo)) 出.set(r.id, "流水号在平台结算到账里用过");
  }
  return 出;
}

/**
 * 回款登记或确认后告诉负责人（自己动手的不通知自己）；同一笔只发一次。
 * 确认时附了一句（T-1853 乙五）：「记上了」这回才发就接在它后面，早发过的另发一条；登记的人不是负责人也告诉一声
 */
export async function 通知到账(byId: string, projectId: string, paymentId: string, 附言 = "", 登记人: string | null = null): Promise<void> {
  const 板块 = 财务板块开着();
  if (!板块 && !附言) return;
  if (板块) await 到账待办(byId, paymentId);
  const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true, ownerId: true } }));
  if (!p) return;
  const 尾 = 附言尾(通知文字打码(附言));
  const 通知 = { kind: "财务待办", link: 到卡(projectId, 金额总览落点) };
  const 发 = (收: string, title: string, body: string, key: string) => 发项目通知({ id: projectId, ownerId: p.ownerId }, [收], { ...通知, title, body, key });
  let 带上了 = false;
  if (板块 && p.ownerId && p.ownerId !== byId) {
    const key = `payment-recorded:${paymentId}`;
    带上了 = !!尾 && !(await 看全部(() => 查一条通知("财务", prisma, { where: { dedupeKey: key }, select: { id: true } })));
    await 发(p.ownerId, `项目「${p.name}」有一笔回款记上了`, `请到项目页查看。${带上了 ? 尾 : ""}`, key);
  }
  if (!尾) return;
  const 收们 = [带上了 ? null : p.ownerId];
  if (登记人 && 登记人 !== p.ownerId) {
    const 登 = await 读人员("财务").user.findFirst({ where: { id: 登记人, active: true }, select: { id: true, name: true, role: true } });
    if (登 && (await 打得开的(await 权限组织(), [登], projectId)).length > 0) 收们.push(登.id);
  }
  for (const 收 of 收们) if (收 && 收 !== byId) await 发(收, `项目「${p.name}」有一笔回款确认了`, `请到项目页查看。${尾}`, `payment-confirm-note:${paymentId}`);
}

/** 告诉过「记上了」的那笔又被别人删了：再告诉一声（T-1541） */
export async function 通知删了到账(byId: string, projectId: string, paymentId: string): Promise<void> {
  const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true } }));
  if (p) await 告诉收到过的人(`payment-recorded:${paymentId}`, projectId, byId, { kind: "财务待办", title: `项目「${p.name}」有一笔回款被删了`, body: "之前告诉过你记上了的一笔回款，已经被删掉，当前回款以项目页为准。", link: 到卡(projectId, 金额总览落点), key: `payment-deleted:${paymentId}` });
}

// ---------------------------------------------------------------- 发票

export const 票种们 = ["普票", "专票"] as const;
/** 票种、税点：没带的格不动，带空的清掉；总开关关着一个都不认 */
export function 发票附加(x: unknown): { error: string } | { 列: { invoiceKind?: string | null; taxRate?: number | null } } {
  const 列: { invoiceKind?: string | null; taxRate?: number | null } = {};
  if (!财务板块开着()) return { 列 };
  const { invoiceKind: 种, taxRate: 率 } = (x ?? {}) as { invoiceKind?: unknown; taxRate?: unknown };
  if (种 !== undefined) {
    if (种 !== null && 种 !== "" && !(票种们 as readonly unknown[]).includes(种)) return { error: "选专票还是普票" };
    列.invoiceKind = (种 as string) || null;
  }
  if (率 !== undefined) {
    if (率 !== null && (typeof 率 !== "number" || !Number.isFinite(率) || 率 < 0 || 率 > 100)) return { error: "税点填 0 到 100" };
    列.taxRate = 率 as number | null;
  }
  return { 列 };
}

/** 这张发票分给了几单：同号码、还有效的别的行（连回收站里的订单） */
export const 同号别行们 = (tx: 包库型<"财务">, i: { id: string; invoiceNo: string | null }) =>
  i.invoiceNo ? 跨单(() => tx.entProjectInvoice.findMany({ where: { invoiceNo: i.invoiceNo, voidedAt: null, id: { not: i.id } }, select: { id: true, projectId: true } })) : Promise.resolve([]);

/** 作废前要报给财务写段的项目：这张发票这一单，加同号还有效的别的单（回收站里的不报，写的时候会整张拒） */
export async function 作废要报的项目(invoiceId: string): Promise<string[]> {
  const 票 = await 看全部(() => prisma.entProjectInvoice.findUnique({ where: { id: invoiceId }, select: { projectId: true, invoiceNo: true } }));
  if (!票) return [];
  const 同号 = 票.invoiceNo ? await 看全部(() => prisma.entProjectInvoice.findMany({ where: { invoiceNo: 票.invoiceNo, voidedAt: null, project: { deletedAt: null } }, select: { projectId: true } })) : [];
  return [票.projectId, ...同号.map((o) => o.projectId)];
}

export const 整张动不了话 = (p: 名行, 原因: string) => `这张发票分给了几单，「${单名(p)}」这一行动不了（${原因}），整张都没作废`;

export type 发票补充 = { 整张单数?: number; 还差?: number; 票种?: string; 税点?: number };
/** 发票卡每张多带的几样：票种税点；能写的人另带「这张分给几单」「还差多少没分」 */
export async function 发票补充们(行们: readonly { id: string; invoiceNo: string | null; invoiceTotal: number | null; invoiceKind: string | null; taxRate: number | null; voidedAt: Date | null }[], 能写: boolean): Promise<Map<string, 发票补充>> {
  const 出 = new Map<string, 发票补充>();
  if (!财务板块开着()) return 出;
  const 号们 = 能写 ? [...new Set(行们.filter((i) => !i.voidedAt && i.invoiceNo).map((i) => i.invoiceNo!))] : [];
  const 同号 = 号们.length ? await 跨单(() => 分段查(号们, (段) => prisma.entProjectInvoice.findMany({ where: { invoiceNo: { in: 段 }, voidedAt: null }, select: { invoiceNo: true, amount: true } }))) : [];
  for (const i of 行们) {
    const 项: 发票补充 = { ...(i.invoiceKind ? { 票种: i.invoiceKind } : {}), ...(i.taxRate != null ? { 税点: i.taxRate } : {}) };
    const 组 = i.voidedAt || !i.invoiceNo ? [] : 同号.filter((o) => o.invoiceNo === i.invoiceNo);
    if (组.length > 1) 项.整张单数 = 组.length;
    if (组.length && i.invoiceTotal != null) {
      // 按分为单位减，只是显示用
      const 差 = Math.round(i.invoiceTotal * 100) - 组.reduce((t, o) => t + Math.round((o.amount ?? 0) * 100), 0);
      if (差 > 0) 项.还差 = 差 / 100;
    }
    出.set(i.id, 项);
  }
  return 出;
}
