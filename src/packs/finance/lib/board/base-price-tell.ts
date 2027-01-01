/** 算提成的底价低于参考底价：告诉财务，不拦（T-1434）。事务提交后调，从不抛。两个价都不写进通知；不看「已附同意」（那是给成交价用的） */
import { 改通知们 } from "@/lib/pack-write/notice";
import { 读项目 } from "@/lib/pack-read";
import { AsyncLocalStorage } from "node:async_hooks";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 单笔, 折算, 汇率表 } from "@/packs/finance/lib/board/price-db";

const prisma = 包库("财务");

const 静默 = new AsyncLocalStorage<true>();
/** 导入、批量补底价走这里：里面的写照做，不发这条提醒（免得一次刷一屏） */
export const 不提醒底价 = <T>(做: () => Promise<T>): Promise<T> => 静默.run(true, 做);

export async function 底价低了告财务(projectId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着() || 静默.getStore()) return;
  try {
    await 看全部(async () => {
      const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true, currency: true, deletedAt: true } });
      if (!p || p.deletedAt) return;
      const c = await prisma.entCommission.findUnique({ where: { projectId }, select: { basePrice: true, basePriceCurrency: true } });
      const f = await prisma.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true, suggestedCurrency: true } });
      const 头 = `base-low:${projectId}:`;
      let key: string | null = null;
      if (c?.basePrice != null && f?.suggestedPrice != null && f.suggestedCurrency) {
        const 币 = c.basePriceCurrency || p.currency;
        const 数 = 折算(单笔(c.basePrice, 币), f.suggestedCurrency, await 汇率表(prisma, projectId));
        // 缺汇率比不了：不发，原来那条也不动
        if (数 == null) return;
        if (Math.round(数 * 100) < Math.round(f.suggestedPrice * 100)) key = `${头}${c.basePrice}:${币}:${f.suggestedPrice}:${f.suggestedCurrency}`;
      }
      await 改通知们("财务", prisma, { dedupeKey: { startsWith: 头, notIn: [key || ""] }, readAt: null }, { readAt: 现在 });
      if (!key) return;
      const org = await 读组织();
      const 财 = await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), projectId, 现在);
      await notify(财, { kind: "财务待办", title: 通知文字打码(`项目「${p.name}」算提成的底价低于参考底价，请核对`), body: "", link: `/projects/${projectId}`, key, 不推飞书: true });
    });
  } catch (e) {
    console.warn("[底价提醒] 没做成：", e instanceof Error ? e.message : e);
  }
}
