/**
 * 改发票金额必须先填原因（T-0751，E-1492）。金额或币种变了才算改金额；只改号码、日期不用。
 * 原因不加列：和「从多少改到多少」一起记在操作记录（AuditLog invoice-update）里，发票卡读最近一条带原因的。
 */
import type { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 发票改金额原因选项, 发票金额字, type 改金额记 } from "./proof-card";
import { 规整原因, 改金额要原因话, 金额刚被改过话 } from "./proof-rules";

type 钱 = { amount: number | null; currency: string };
export const 钱同 = (a: number | null, b: number | null) => a === b || (a != null && b != null && Math.abs(a - b) < 0.005);
const 钱of = (x: 钱): 钱 => ({ amount: x.amount, currency: x.currency });

/** 打开表单时看到的旧金额（prevAmount / prevCurrency）和库里现在的对不上 = 别人刚改过，不存；没带的不判 */
export function 旧金额过期(现: 钱, x: unknown): string | null {
  const v = (x ?? {}) as { prevAmount?: unknown; prevCurrency?: unknown };
  const 额变 = v.prevAmount !== undefined && !(v.prevAmount === null || typeof v.prevAmount === "number" ? 钱同(v.prevAmount, 现.amount) : false);
  return 额变 || (v.prevCurrency !== undefined && v.prevCurrency !== 现.currency) ? 金额刚被改过话 : null;
}

/** 金额没变 = {}；变了没写原因 = { error }；变了且写了 = 留痕用的 { 原因, 摘要 } */
export function 判改金额(前: 钱, 后: 钱 & { invoiceNo: string }, x: unknown, 录金额: boolean): { error: string } | { error?: undefined; 原因?: string; 摘要?: string } {
  if (!录金额 || (钱同(前.amount, 后.amount) && 前.currency === 后.currency)) return {};
  const 因 = (x as { amountReason?: unknown } | null)?.amountReason;
  if (typeof 因 !== "string" || !因.trim()) return { error: 改金额要原因话 };
  const 判 = 规整原因(因, 发票改金额原因选项);
  if (!判.ok) return { error: 判.error };
  return { 原因: 判.值, 摘要: `改了发票 ${后.invoiceNo} 的金额：${发票金额字(前)} → ${发票金额字(后)}，原因：${判.值}` };
}

/** 一个项目里每张发票最近一次改金额的记录（发票 id → 记录）。只给已经判过能看金额的入口用；看全部 = 负责人也要读得到财务留的那条 */
export async function 最近改金额们(db: Pick<typeof prisma, "auditLog">, projectId: string): Promise<Map<string, 改金额记>> {
  const 行们 = await 看全部(() => db.auditLog.findMany({
    where: { entity: "Project", entityId: projectId, action: "invoice-update", detail: { contains: '"原因":' } },
    orderBy: [{ at: "desc" }, { id: "desc" }], select: { userName: true, detail: true },
  }));
  const 出 = new Map<string, 改金额记>();
  for (const r of 行们) {
    try {
      const d = JSON.parse(r.detail ?? "null") as { 发票?: string; 改前?: 钱; 改后?: 钱; 原因?: string } | null;
      if (d?.发票 && d.改前 && d.改后 && d.原因 && !出.has(d.发票)) 出.set(d.发票, { 人: r.userName, 原因: d.原因, 前: 钱of(d.改前), 后: 钱of(d.改后) });
    } catch { /* 读不懂的留痕跳过 */ }
  }
  return 出;
}
