/**
 * 停付费恢复（T-1870，02-开发与发版/停付费恢复步骤.md 第三节）：停用期间进订单的单，补赢单日汇率、补固定提成。
 * 取汇率、固定都走现成函数（补取赢单汇率、补固定名下 + 固定实际提成），这里只挑单。停用前就没固定的不动。跑它的是 scripts/ent-resume-commission.ts
 */
import { 包库 } from "@/lib/pack-db";
import { 读项目 } from "@/lib/pack-read";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 查完再写 } from "@/lib/check-then-write";
import { 记操作 } from "@/lib/pack-write/notice";
import { 结算写, 看全部, 系统写 } from "@/lib/team-scope";
import type { FxDeps } from "@/lib/fx/rate";
import { 默认币种 } from "@/lib/currency";
import { 分段查 } from "@/lib/sql-chunk";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 算固定, 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { 待固定的项目, 补固定名下 } from "@/packs/finance/lib/commission-autofix";
import { 外币们, 补取赢单汇率 } from "@/packs/finance/lib/order-fx-db";

const prisma = 包库("财务");
const 做的人 = { id: "system", name: "Becky（服务方）" };

export type 日志文 = (种: "汇率" | "提成", detail: Record<string, unknown>) => { summary: string; detail: Record<string, unknown> };
export type 预看 = { projectId: string; 缺汇率: string[] } & ({ 合计: number; 币种: string } | { 因: string });

/** 还缺赢单日汇率的外币：没有行，或率是空的且没确认 */
async function 缺汇率的(projectId: string): Promise<string[]> {
  if (!回款汇率开着()) return [];
  const 币们 = await 外币们(prisma, projectId);
  if (!币们.length) return [];
  const 行 = new Map((await prisma.entProjectFx.findMany({ where: { projectId } })).map((r) => [r.currency, r]));
  return 币们.filter((c) => { const r = 行.get(c); return !r || (r.rate == null && !r.confirmedAt); });
}

/** 没固定提成的订单（待固定的项目 同条件），按停用期间有没有进订单的节点记录分两组 */
async function 候选(停用: Date, 恢复: Date): Promise<{ 进订单: { id: string; ownerId: string }[]; 停用前: string[] }> {
  const 人们 = await 读项目("财务").project.findMany({ where: { phase: "订单", deletedAt: null }, select: { ownerId: true }, distinct: ["ownerId"], orderBy: { ownerId: "asc" } });
  const 全: { id: string; ownerId: string }[] = [];
  for (const { ownerId } of 人们) for (const p of await 待固定的项目(prisma, ownerId)) 全.push({ id: p.id, ownerId });
  全.sort((a, b) => a.id.localeCompare(b.id));
  const 记录 = await 分段查(全.map((p) => p.id), (段) => 读项目("财务").projectNodeLog.findMany({ where: { projectId: { in: 段 }, at: { gte: 停用, lte: 恢复 }, toPhase: "订单", OR: [{ fromPhase: null }, { fromPhase: { not: "订单" } }] }, select: { projectId: true } }));
  const 进了 = new Set(记录.map((r) => r.projectId));
  return { 进订单: 全.filter((p) => 进了.has(p.id)), 停用前: 全.filter((p) => !进了.has(p.id)).map((p) => p.id) };
}

/** 只读。合计按此刻算；缺汇率的外币单这里可能显示固定不了 */
export async function 查补提成(停用: Date, 恢复: Date): Promise<{ 进订单: 预看[]; 停用前: string[] }> {
  if (await 正在切换视图()) throw new Error("正在切换视图，恢复脚本不跑");
  return 系统写(() => 看全部(async () => {
    const 名单 = await 候选(停用, 恢复);
    const 出: 预看[] = [];
    for (const { id } of 名单.进订单) {
      const 缺汇率 = await 缺汇率的(id);
      const r = await 算固定(prisma, id);
      if (!("数据" in r)) { 出.push({ projectId: id, 缺汇率, 因: r.因 }); continue; }
      const c = await prisma.entCommission.findUnique({ where: { projectId: id }, select: { basePriceCurrency: true } });
      出.push({ projectId: id, 缺汇率, 合计: r.数据.fixedTotal, 币种: r.数据.fixedCurrency || c?.basePriceCurrency || 默认币种 });
    }
    return { 进订单: 出, 停用前: 名单.停用前 };
  }));
}

/** 先补汇率（取到率后它自己会给已确认结算的单固定提成），再固定剩下的。再跑一次：固定过的不在候选里，有率的不再取 */
export async function 写补提成(停用: Date, 恢复: Date, 现在: Date, 说: 日志文, deps?: Partial<FxDeps>) {
  if (await 正在切换视图()) throw new Error("正在切换视图，恢复脚本不跑");
  return 系统写(() => 看全部(async () => {
    const { 进订单 } = await 候选(停用, 恢复);
    const 汇率补了: string[] = [], 汇率没取到: string[] = [], 出错: string[] = [];
    for (const { id } of 进订单) {
      try {
        const 缺 = await 缺汇率的(id);
        if (!缺.length) continue;
        const 行数 = await prisma.entProjectFx.count({ where: { projectId: id } });
        const 取到 = await 补取赢单汇率(id, deps);
        const 新行 = (await prisma.entProjectFx.count({ where: { projectId: id } })) - 行数;
        const 还缺 = await 缺汇率的(id);
        if (还缺.length) 汇率没取到.push(id);
        if (!取到 && !新行) continue;
        汇率补了.push(id);
        const { summary, detail } = 说("汇率", { 币种: 缺, 新建行: 新行, 取到, 还缺 });
        await 查完再写((tx) => 记操作("财务", tx, { userId: 做的人.id, userName: 做的人.name, action: "update", entity: "Project", entityId: id, at: 现在, summary, detail: JSON.stringify(detail) }));
      } catch { 出错.push(id); }
    }
    for (const { id, ownerId } of 进订单) {
      try {
        await 结算写(() => 查完再写((tx) => 补固定名下(tx, 做的人, ownerId, (t, i) => 固定实际提成(t, i, 现在), () => 说("提成", { 触发: "停付费恢复" }), { id })));
      } catch { 出错.push(id); }
    }
    const 固定了 = await 分段查(进订单.map((p) => p.id), (段) => prisma.entCommission.findMany({ where: { projectId: { in: 段 }, fixedAt: { not: null } }, select: { projectId: true, fixedTotal: true, fixedCurrency: true, basePriceCurrency: true }, orderBy: { projectId: "asc" } }));
    return {
      固定了: 固定了.map((c) => ({ projectId: c.projectId, 合计: c.fixedTotal ?? 0, 币种: c.fixedCurrency || c.basePriceCurrency || 默认币种 })),
      汇率补了, 汇率没取到, 出错,
    };
  }));
}
