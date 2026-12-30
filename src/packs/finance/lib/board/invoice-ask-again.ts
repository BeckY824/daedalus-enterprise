/** 退回后还等着重提的开票申请：每个项目只看最近一张，还是「已退回」、还要票、没丢单（丢单留了钱的照算）。接手提醒和消息现况共用（T-1557） */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 丢单留了钱 } from "@/packs/finance/lib/board/change-lost";

const prisma = 包库("财务");

export async function 还等重提的(项们: readonly { id: string; result: string | null }[]) {
  const 单们 = await 看全部(() => 分段查([...new Set(项们.map((p) => p.id))], (段) => prisma.entInvoiceRequest.findMany({ where: { projectId: { in: 段 } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, projectId: true, status: true, returnReason: true, byUserId: true, handledAt: true } })));
  const 最近 = new Map<string, (typeof 单们)[number]>();
  for (const x of 单们) if (!最近.has(x.projectId)) 最近.set(x.projectId, x); // 一个项目的申请都在同一段里，段内新的在前
  // 较早那张还在「待开」（发票作废会退回待开）时提不了新的，也不算
  const 在途 = new Set(单们.filter((x) => x.status === "待开").map((x) => x.projectId));
  for (const [id, x] of 最近) if (x.status !== "已退回" || 在途.has(id)) 最近.delete(id);
  const 财 = new Map((await 看全部(() => 分段查([...最近.keys()], (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, invoiceWish: true, cancelStatus: true, cancelKeepAmount: true } })))).map((f) => [f.projectId, f]));
  for (const p of 项们) {
    const f = 财.get(p.id);
    if (f?.invoiceWish !== "要票" || (丢了(p) && !丢单留了钱(f))) 最近.delete(p.id);
  }
  return 最近;
}
