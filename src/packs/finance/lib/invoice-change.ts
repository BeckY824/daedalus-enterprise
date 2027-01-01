/**
 * 改发票金额必须先填原因（T-0751，E-1492）。金额、币种或整张票金额变了才算改金额；只改号码、日期、含几单不用。
 * 原因不加列：和「从多少改到多少」一起记在操作记录（AuditLog invoice-update）里，发票卡读最近一条带原因的。
 */
import { 查操作 } from "@/lib/pack-write/notice";
import type { 包库型 } from "@/lib/pack-db";
import { 核手填原因, type 原因门槛 } from "@/lib/enterprise/reason-text";
import type { PrismaClient } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 改金额字, type 改金额记 } from "@/lib/project/proof-card";
import { 发票改金额原因选项 } from "@/lib/project-core/proof-card";
import { 规整原因, 改金额要原因话, 金额刚被改过话, 整张刚被改过话, 钱同, 整张票变了, 改额叫法 } from "@/lib/project-core/proof-rules";

export { 钱同 };
type 钱 = { amount: number | null; currency: string };
type 票 = 钱 & { invoiceNo: string | null; orderCount: number | null; invoiceTotal: number | null };
type 整张变 = { 前: number | null; 后: number | null };
const 钱of = (x: 钱): 钱 => ({ amount: x.amount, currency: x.currency });

/** 打开表单时看到的旧金额（prevAmount / prevCurrency / prevInvoiceTotal）和库里现在的对不上 = 别人刚改过，不存；没带的不判 */
export function 旧金额过期(现: 钱 & { invoiceTotal: number | null }, x: unknown): string | null {
  const v = (x ?? {}) as { prevAmount?: unknown; prevCurrency?: unknown; prevInvoiceTotal?: unknown };
  const 不同 = (旧: unknown, 今: number | null) => 旧 !== undefined && !(旧 === null || typeof 旧 === "number" ? 钱同(旧, 今) : false);
  if (不同(v.prevAmount, 现.amount) || (v.prevCurrency !== undefined && v.prevCurrency !== 现.currency)) return 金额刚被改过话;
  return 不同(v.prevInvoiceTotal, 现.invoiceTotal) ? 整张刚被改过话 : null;
}

/** 金额没变 = {}；变了没写原因 = { error }；变了且写了 = { 摘要, 留痕 }。号列 = 这次要写进库的声明（没有 invoiceTotal = 库里的不动） */
export function 判改金额(前: 票, 后: 票 & { invoiceNo: string }, 号列: { invoiceTotal?: number | null }, x: unknown, 录金额: boolean, 手填: 原因门槛 | null = null): { error: string } | { error?: undefined; 摘要?: string; 留痕?: { 原因: string; 整张票金额?: 整张变 } } {
  if (!录金额) return {};
  const 同号 = 前.invoiceNo === 后.invoiceNo;
  const 新整张 = 同号 ? (号列.invoiceTotal === undefined ? 前.invoiceTotal : 号列.invoiceTotal) : 后.invoiceTotal;
  const 本变 = !钱同(前.amount, 后.amount) || 前.currency !== 后.currency;
  const 整变 = 整张票变了(同号, 前.invoiceTotal, 新整张);
  if (!本变 && !整变) return {};
  const 多单 = 前.orderCount != null || 后.orderCount != null;
  const 因 = (x as { amountReason?: unknown } | null)?.amountReason;
  if (typeof 因 !== "string" || !因.trim()) return { error: 改金额要原因话(改额叫法(本变, 整变, 多单)) };
  const 判 = 手填 ? 核手填原因(因, 手填, "改发票金额") : 规整原因(因, 发票改金额原因选项);
  if (!判.ok) return { error: 判.error };
  const 整张 = 整变 ? { 前: 前.invoiceTotal, 后: 新整张 } : undefined;
  return {
    摘要: `改了发票 ${后.invoiceNo} 的金额：${改金额字({ 前, 后, 整张 }, 多单)}，原因：${判.值}`,
    留痕: { 原因: 判.值, ...(整张 ? { 整张票金额: 整张 } : {}) },
  };
}

/**
 * 一个项目里每张发票最近一次改金额的记录（发票 id → 记录）。只给已经判过能看金额的入口用；看全部 = 负责人也要读得到财务留的那条。
 * 看整张 = 能写发票的人才给整张票金额（减去本单就是别的订单的金额）；其余人那部分不给，只改了整张票金额的那次整条跳过
 */
export async function 最近改金额们(db: Pick<包库型<"财务">, "auditLog">, projectId: string, 看整张: boolean): Promise<Map<string, 改金额记>> {
  const 行们 = await 看全部(() => 查操作("财务", db, {
    where: { entity: "Project", entityId: projectId, action: "invoice-update", detail: { contains: '"原因":' } },
    orderBy: [{ at: "desc" }, { id: "desc" }], select: { userName: true, detail: true },
  }));
  const 出 = new Map<string, 改金额记>();
  for (const r of 行们) {
    try {
      const d = JSON.parse(r.detail ?? "null") as { 发票?: string; 改前?: 钱; 改后?: 钱; 原因?: string; 整张票金额?: 整张变 } | null;
      if (!d?.发票 || !d.改前 || !d.改后 || !d.原因 || 出.has(d.发票)) continue;
      if (!看整张 && 钱同(d.改前.amount, d.改后.amount) && d.改前.currency === d.改后.currency) continue;
      出.set(d.发票, { 人: r.userName, 原因: d.原因, 前: 钱of(d.改前), 后: 钱of(d.改后), ...(看整张 && d.整张票金额 ? { 整张: d.整张票金额 } : {}) });
    } catch { /* 读不懂的留痕跳过 */ }
  }
  return 出;
}

/** 记开票事件用的那一天：表单填的开票日，没填或不成日期就用当下 */
export const 规整开票日 = (x: unknown): Date | null => { const d = (x as { invoiceDate?: unknown } | null)?.invoiceDate; const t = typeof d === "string" && d ? new Date(d) : null; return t && !Number.isNaN(t.getTime()) ? t : null; };
