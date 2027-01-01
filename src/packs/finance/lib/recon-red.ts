/**
 * 对账导入照记的红字（T-1396）：页面上录红字、作废原票前会问一句，导入直接照记，所以在导入结果里把「原票已作废」的那几张红字列出来。
 * 按读结果时的发票现状算，只给订单名和发票号码；不落批次表。
 */
import { 查导入行们 } from "@/lib/pack-write/import-batch";
import { 读项目 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 单名 } from "@/packs/finance/lib/board/proof-extra";
import { 红字要问, 作废要问 } from "@/lib/project-core/proof-rules";
import type { 步 } from "@/packs/finance/lib/recon-steps";

const prisma = 包库("财务");

export type 照记红字 = { 订单: string; 号码: string };

const 本单票 = (projectId: string) => prisma.entProjectInvoice.findMany({ where: { projectId }, select: { id: true, amount: true, currency: true, voidedAt: true, invoiceNo: true } });

export async function 照记的红字(批次Id: string, 步们: 步[]): Promise<照记红字[]> {
  const 写成 = await 查导入行们("财务", prisma, { where: { batchId: 批次Id, entity: { in: ["recon:发票", "recon:发票作废"] }, undo: null }, select: { externalId: true } });
  if (!写成.length) return [];
  return 看全部(async () => {
    const 红们 = new Map<string, { projectId: string; 号码: string }>();
    for (const s of 写成.map((r) => 步们[Number(r.externalId)])) {
      const v = await prisma.entProjectInvoice.findUnique({ where: { id: s.行编号 } });
      if (!v) continue;
      if (s.类 === "发票") {
        // 和页面改发票同一条：金额或币种变了才算
        if (v.voidedAt || (v.amount === s.期.amount && v.currency === s.期.currency)) continue;
        if (红字要问(await 本单票(v.projectId), v.id, v.amount, v.currency)) 红们.set(v.id, { projectId: v.projectId, 号码: v.invoiceNo ?? "" });
        continue;
      }
      if (!v.voidedAt) continue;
      // 分给几单的整张一起作废（同号、同一个作废时刻），各单按自己那一行比
      const 行们 = v.invoiceNo ? await prisma.entProjectInvoice.findMany({ where: { invoiceNo: v.invoiceNo, voidedAt: v.voidedAt } }) : [v];
      for (const 行 of 行们) {
        const 们 = await 本单票(行.projectId);
        if (!作废要问(们, 行)) continue;
        for (const 红 of 们) {
          if (!红.voidedAt && 红.currency === 行.currency && 红.amount != null && Math.abs(红.amount + 行.amount!) < 0.005) 红们.set(红.id, { projectId: 行.projectId, 号码: 红.invoiceNo ?? "" });
        }
      }
    }
    if (!红们.size) return [];
    const 单们 = await 分段查([...new Set([...红们.values()].map((x) => x.projectId))], (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, pooledAt: true, customer: { select: { pool: { select: { customerId: true } } } } } }));
    const 名们 = new Map(单们.map((p) => [p.id, 单名(p)]));
    return [...红们.values()].map((x) => ({ 订单: 名们.get(x.projectId) ?? "认不出的订单", 号码: x.号码 })).sort((a, b) => a.号码.localeCompare(b.号码));
  });
}
