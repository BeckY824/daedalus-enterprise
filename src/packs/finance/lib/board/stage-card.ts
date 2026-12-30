/**
 * 项目页「付款阶段」卡的读法（T-1056 界面-04）。看不看得到、能点什么都在这里按 付款情况 和业务角色判；算钱不在这里。
 */
import type { SessionUser } from "@/lib/auth";
import { 包库, 整库 } from "@/lib/pack-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 是首款节点 } from "@/packs/finance/lib/finance-required";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 付款情况 } from "@/packs/finance/lib/board/stage-view-db";
import { 老单吗, 段版本, 读钱, 分组 } from "@/packs/finance/lib/board/stage-db";
import { 原到账编号 } from "@/packs/finance/lib/board/money";
import { 冲抵串 } from "@/packs/finance/lib/board/alloc-seen";
import type { Prisma } from "@/generated/prisma";
import { 各段开票 } from "@/packs/finance/lib/board/stage-invoiced";
import { 读应收, 项目列 } from "@/packs/finance/lib/board/stage-receivable";
import { 分, 元 } from "@/packs/finance/lib/board/money";
import { 读退款卡 } from "@/packs/finance/lib/board/refund-card";
import { 读合同付足, type 付足 } from "@/packs/finance/lib/board/contract-paid";
import { 合同格币种 } from "@/lib/project/order-amount";

const prisma = 包库("财务");

export type 付款阶段卡数据 = NonNullable<Awaited<ReturnType<typeof 读付款阶段卡>>>;

/** 回 null 就不下发、不画：关着、别人、平台单、没有应收也没收过钱也没有段 */
export async function 读付款阶段卡(me: SessionUser, projectId: string) {
  if (!财务板块开着()) return null;
  const 情 = await 付款情况(me, projectId);
  if (!情 || (!情.段们.length && !情.按币.length)) return null;
  if ((await 读应收(整库("财务"), projectId)) === "平台单") return null;
  const [org, p, 老, 款们, 冲行们, 票们] = await Promise.all([
    权限组织(),
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { ...项目列, invoicedAmount: true } }),
    老单吗(projectId),
    prisma.entProjectPayment.findMany({ where: { projectId, confirmedAt: { not: null } }, orderBy: [{ paidAt: "asc" }, { id: "asc" }], select: { id: true, paidAt: true, amount: true, currency: true, part: true } }),
    prisma.entPaymentAlloc.findMany({ where: { projectId } }),
    prisma.entProjectInvoice.findMany({ where: { projectId }, select: { currency: true, amount: true, voidedAt: true } }),
  ]);
  const 财 = 能办("财务", me, org), 公海 = !!p.pooledAt; // 公海里的单先领取，卡上不给动钱的钮
  const 已冲 = new Map(情.按币.flatMap((b) => Object.entries(b.各段已冲)));
  const 手续费 = new Map(情.按币.flatMap((b) => Object.entries(b.各段手续费 ?? {})));
  // 旧登记：从没录过发票、只手填过已开票金额（同 已开票合计of：录过又全作废算未开）。说不出是哪一段开的
  const 旧登记 = !票们.length && (p.invoicedAmount ?? 0) > 0 ? { 金额: p.invoicedAmount!, 币种: 合同格币种(p) } : null;
  const 开票 = 旧登记 ? new Map<string, null>() : 各段开票(情.段们, 票们.filter((t) => !t.voidedAt));
  // 多收那行的「退款」和退款卡是同一套登记框，能退哪几笔也用它的读法
  const 退 = 财 && !公海 && 情.按币.some((b) => b.多收) ? await 读退款卡(me, projectId) : null;
  const 付足 = 情.按币.some((b) => b.多收) ? await 读合同付足(prisma as unknown as Prisma.TransactionClient, projectId) : {};
  const 段们 = 情.段们.map((s) => {
    const 数 = 已冲.get(s.id) ?? 0, 额 = s.amount ?? 0;
    return {
      id: s.id, name: s.name, percent: s.percent, amount: 额, currency: s.currency, part: s.part,
      triggerEvent: s.triggerEvent, days: s.days, dayKind: s.dayKind, shipBatch: s.shipBatch, dueDate: s.dueAt ? 北京日(s.dueAt) : null, 手填日: s.dueManual,
      retention: s.retention, beforeShip: s.beforeShip, 已冲: 数, ...(手续费.has(s.id) ? { 手续费: 手续费.get(s.id)! } : {}), 开票: 开票.get(s.id) ?? null,
      到账: !额 ? null : 数 >= 额 ? ("到齐" as const) : 数 > 0 ? ("部分" as const) : ("没到" as const),
    };
  });
  const 分到 = 分到回款(情.段们, await 读钱(prisma as unknown as Prisma.TransactionClient, projectId, 老), 冲行们.filter((x) => x.manual),
    // 只分真到账的钱，手续费补的那部分不算哪笔回款冲来的
    new Map([...已冲].map(([id, n]) => [id, 元(分(n) - 分(手续费.get(id) ?? 0))])));
  return {
    /** 保存时带回去对（别人改过就拒）；草稿也按这个认，段变过了旧草稿不带回 */
    版: 段版本(情.段们),
    能改: !公海,
    能冲: 财 && !公海,
    能选多收: 财 && !公海,
    /** 签订合同已经完成：改应收日要写原因 */
    要原因: p.phase === "订单" || 是首款节点(p.node),
    老单: 老,
    段们,
    旧开票: 旧登记,
    退款: 退?.能登记 && 退.可退.length ? { 可退: 退.可退, 变更们: 退.变更们, 合同付足: 退.合同付足 } : null,
    币们: 情.按币.map((b): { 币种: string; 多收: typeof b.多收; 合同付足?: 付足 } => ({ 币种: b.币种, 多收: b.多收, ...(b.多收 && 付足[b.币种] ? { 合同付足: 付足[b.币种] } : {}) })),
    追加款欠: 情.追加款欠.map((x) => x.话),
    提示: 情.提示,
    不自动判: 情.不自动判,
    回款: 款们.map((r) => ({ id: r.id, 日: 北京日(r.paidAt), amount: r.amount, currency: r.currency, part: r.part, 见: 冲抵串(冲行们.filter((x) => x.paymentId === r.id)), ...分到.of(r.id, r.amount) })),
  };
}

/**
 * 「回款」行写每笔钱现在在哪。库里手改过的冲抵行不会跟着段变小、跟着退款扣，所以不照抄：
 * 以各段现在的已冲为准分回每笔到账（手改的先认），每笔 = 冲到各段 + 已退 + 没冲到段。
 */
function 分到回款(段们: Parameters<typeof 分组>[0], 钱: Awaited<ReturnType<typeof 读钱>>, 手改们: readonly { paymentId: string; stageId: string; amount: number }[], 已冲: ReadonlyMap<string, number>) {
  const 冲到 = new Map<string, Map<string, number>>();
  const 退了 = new Map<string, number>();
  const 余 = new Map<string, number>(); // 按拆开的到账号：还能分多少
  for (const x of 钱.到账们) if (x.已确认) 余.set(x.id, x.金额分);
  for (const r of 钱.退款们) {
    if (!r.已确认 || !余.has(r.paymentId)) continue;
    余.set(r.paymentId, 余.get(r.paymentId)! - r.金额分);
    const 原 = 原到账编号(r.paymentId);
    退了.set(原, (退了.get(原) ?? 0) + r.金额分);
  }
  for (const g of 分组(段们, 钱)) {
    const 缺 = new Map(g.段们.map((s) => [s.id, 分(已冲.get(s.id) ?? 0)]));
    const 款 = g.到账们.filter((x) => x.已确认).sort((a, b) => a.时刻 - b.时刻);
    const 给 = (id: string, stageId: string, 最多: number) => {
      const n = Math.min(最多, 缺.get(stageId) ?? 0, 余.get(id) ?? 0);
      if (!(n > 0)) return 0;
      缺.set(stageId, 缺.get(stageId)! - n);
      余.set(id, 余.get(id)! - n);
      const 原 = 原到账编号(id), 出 = 冲到.get(原) ?? new Map<string, number>();
      冲到.set(原, 出.set(stageId, (出.get(stageId) ?? 0) + n));
      return n;
    };
    for (const m of 手改们) {
      let 要 = 分(m.amount);
      for (const x of 款) if (原到账编号(x.id) === m.paymentId && x.币种 === 段们.find((s) => s.id === m.stageId)?.currency) 要 -= 给(x.id, m.stageId, 要);
    }
    for (const x of 款) for (const s of g.段们) if (s.currency === x.币种) 给(x.id, s.id, Infinity);
  }
  return {
    of: (paymentId: string, 金额: number) => {
      const 出 = 冲到.get(paymentId), 退 = 退了.get(paymentId) ?? 0;
      const 冲 = 段们.filter((s) => 出?.has(s.id)).map((s) => ({ stageId: s.id, amount: 元(出!.get(s.id)!) }));
      return { 冲, 已退: 元(退), 没冲到: 元(Math.max(0, 分(金额) - 退 - [...(出?.values() ?? [])].reduce((n, x) => n + x, 0))) };
    },
  };
}
