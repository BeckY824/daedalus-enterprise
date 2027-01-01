/**
 * 有已确认回款、发过货或开过票（T-1615，下面各处「已确认回款」都含这两样）的项目 / 客户不能彻底删（金额第二刀 E-1309 第 2 题选 A、E-1310：「手动和自动都不删」，删客户连带删项目也拦）。
 * 「已确认」只看回款的确认时刻（EntProjectPayment.confirmedAt 非空），不拿结算状态凑。
 * 只拦「彻底」：移进回收站、从回收站还原都不受影响。已确认回款只有在财务管理 / 凭证开着时才会产生，所以开关一直关着的实例里这里永远查不到行 = 和以前一样。
 * 入口：回收站手动彻底删（soft-delete.ts 彻底删除）、30 天到期自动清（清过期）、不走回收站的真删客户（customers/actions.ts 搬走并删）。
 * 查的时候连回收站里的（已软删的）项目一起看，所以包在 看全部 + 看已删 里。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";

type Tx = Prisma.TransactionClient;
export const 有已确认回款话 = "已有回款、发货或开票记录，不能彻底删除";

/** 发出去的货、开出去的票同回款一样要留（T-1615）：只认已发货 / 已签收的发货单、没作废的发票。同样不看开关；作废的票不算 */
const 发出 = { status: { in: ["已发货", "已签收"] } };
const 有效票 = { voidedAt: null } as const;

/** 这些项目里，有已确认回款、发过货或开过票的项目 id */
export async function 有已确认回款的项目(db: Tx, projectIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!projectIds.length) return 出;
  const ids = [...new Set(projectIds)], 选 = { projectId: true } as const;
  const 行 = await 看全部(() => 看已删(async () => [
    ...(await 分段查(ids, (段) => db.entProjectPayment.findMany({ where: { projectId: { in: 段 }, confirmedAt: { not: null } }, select: 选 }))),
    ...(await 分段查(ids, (段) => db.entShipment.findMany({ where: { projectId: { in: 段 }, ...发出 }, select: 选 }))),
    ...(await 分段查(ids, (段) => db.entProjectInvoice.findMany({ where: { projectId: { in: 段 }, ...有效票 }, select: 选 }))),
  ]));
  for (const r of 行) 出.add(r.projectId);
  return 出;
}

/** 这些客户里，名下（含回收站里的）有上面那种项目的客户 id：删客户连带删项目，一样拦 */
export async function 有已确认回款的客户(db: Tx, customerIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!customerIds.length) return 出;
  const ids = [...new Set(customerIds)], 选 = { project: { select: { customerId: true } } } as const;
  const 行 = await 看全部(() => 看已删(async () => [
    ...(await 分段查(ids, (段) => db.entProjectPayment.findMany({ where: { confirmedAt: { not: null }, project: { customerId: { in: 段 } } }, select: 选 }))),
    ...(await 分段查(ids, (段) => db.entShipment.findMany({ where: { ...发出, project: { customerId: { in: 段 } } }, select: 选 }))),
    ...(await 分段查(ids, (段) => db.entProjectInvoice.findMany({ where: { ...有效票, project: { customerId: { in: 段 } } }, select: 选 }))),
  ]));
  for (const r of 行) if (r.project?.customerId) 出.add(r.project.customerId);
  return 出;
}

/**
 * 进了没作废批次的平台单一样不能彻底删（T-1056）：批次照算，单没了账就对不上。进回收站不受影响。
 * 不看开关（同 finance-board/has-records.ts，进过批次就是进过）；从没开过财务板块的实例查不到行
 */
export const 进了批次话 = "进了平台结算批次，不能彻底删除";
const 没作废 = { voidedAt: null } as const;
export async function 进了批次的项目(db: Tx, projectIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!projectIds.length) return 出;
  for (const r of await 分段查([...new Set(projectIds)], (s) => 看全部(() => 看已删(() => db.entPlatformSettleItem.findMany({ where: { projectId: { in: s }, settle: 没作废 }, select: { projectId: true } }))))) 出.add(r.projectId);
  return 出;
}
export async function 进了批次的客户(db: Tx, customerIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!customerIds.length) return 出;
  for (const r of await 分段查([...new Set(customerIds)], (s) => 看全部(() => 看已删(() => db.entPlatformSettleItem.findMany({ where: { settle: 没作废, project: { customerId: { in: s } } }, select: { project: { select: { customerId: true } } } }))))) 出.add(r.project.customerId);
  return 出;
}

/**
 * 录过低价成交的单一样不能彻底删（T-1056）：原因和客户同意截图是凭证，删项目会连记录一起带走。同样不看开关
 */
export const 有低价记录话 = "有低价成交记录（含客户同意截图），不能彻底删除";
const 低价 = { kind: "低价" } as const;
export async function 有低价记录的项目(db: Pick<Tx, "entPriceLog">, projectIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!projectIds.length) return 出;
  for (const r of await 分段查([...new Set(projectIds)], (s) => 看全部(() => 看已删(() => db.entPriceLog.findMany({ where: { ...低价, projectId: { in: s } }, select: { projectId: true } }))))) 出.add(r.projectId);
  return 出;
}
export async function 有低价记录的客户(db: Tx, customerIds: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!customerIds.length) return 出;
  for (const r of await 分段查([...new Set(customerIds)], (s) => 看全部(() => 看已删(() => db.entPriceLog.findMany({ where: { ...低价, project: { customerId: { in: s } } }, select: { project: { select: { customerId: true } } } }))))) 出.add(r.project.customerId);
  return 出;
}

/** 彻底删之前问一句：能删回 null，不能删回原因（已确认回款的话优先） */
export async function 不能彻底删话(db: Tx, 类: "项目" | "客户", ids: readonly string[]): Promise<string | null> {
  if ((await (类 === "项目" ? 有已确认回款的项目 : 有已确认回款的客户)(db, ids)).size) return 有已确认回款话;
  if ((await (类 === "项目" ? 进了批次的项目 : 进了批次的客户)(db, ids)).size) return 进了批次话;
  if ((await (类 === "项目" ? 有低价记录的项目 : 有低价记录的客户)(db, ids)).size) return 有低价记录话;
  return null;
}

/**
 * 回收站「留不留」的唯一判法（审后改 2 / 3 / 4）：到期自动清（清过期）和回收站列表的旗都走这里，不各写一份。
 * 留客户 = 已在回收站的客户里，名下有项目带已确认回款的；留项目 = 自己有已确认回款，或所属客户被留住。
 */
export type 留住 = { 留客户: Set<string>; 留项目: Set<string> };
/** 回款 / 批次 = 其中因为已确认回款、进了批次留住的部分（列表上的话按它分；剩下的是有低价记录） */
/** 入参：客户 id 只传「已在回收站」的；项目带上所属客户 id。每项最多 ceil(n/500) 句 SQL，不逐条查 */
export async function 算留住(db: Tx, 入: { 客户: readonly string[]; 项目: readonly { id: string; customerId: string }[] }): Promise<留住 & { 回款: 留住; 批次: 留住 }> {
  const ids = 入.项目.map((p) => p.id);
  const 合 = (客户: Set<string>, 项目: Set<string>): 留住 => {
    for (const p of 入.项目) if (客户.has(p.customerId)) 项目.add(p.id);
    return { 留客户: 客户, 留项目: 项目 };
  };
  const 回款 = 合(await 有已确认回款的客户(db, 入.客户), await 有已确认回款的项目(db, ids));
  const 批次 = 合(await 进了批次的客户(db, 入.客户), await 进了批次的项目(db, ids));
  const 价 = 合(await 有低价记录的客户(db, 入.客户), await 有低价记录的项目(db, ids));
  const 并 = (k: keyof 留住) => new Set([...回款[k], ...批次[k], ...价[k]]);
  return { 留客户: 并("留客户"), 留项目: 并("留项目"), 回款, 批次 };
}
/** 一行（客户 / 项目 / 联系人 / 沟通）该不该留：客户已在回收站且被留住，或它挂的项目被留住 */
export function 被留住(l: 留住, x: { 客户?: { id: string; 也删了: boolean } | null; 项目id?: string | null }): boolean {
  return !!(x.客户?.也删了 && l.留客户.has(x.客户.id)) || !!(x.项目id && l.留项目.has(x.项目id));
}

/**
 * 回收站里可能被留住的（列表用来补取「过了 30 天仍留着」的行）：已确认回款挂在回收站的项目上、或回收站的客户名下。
 * 只是候选，最终谁留由 算留住 判；一句 SQL，行数 = 回收站里带已确认回款的项目数（很小）
 */
export async function 留住候选(db: Tx): Promise<{ 客户: string[]; 项目: { id: string; customerId: string }[] }> {
  const 在收 = { OR: [{ project: { deletedAt: { not: null } } }, { project: { customer: { deletedAt: { not: null } } } }] };
  const 选 = { select: { project: { select: { id: true, customerId: true, deletedAt: true, customer: { select: { deletedAt: true } } } } } } as const;
  const 行 = await 看全部(() => 看已删(async () => [
    ...(await db.entProjectPayment.findMany({ where: { confirmedAt: { not: null }, ...在收 }, ...选 })),
    ...(await db.entShipment.findMany({ where: { ...发出, ...在收 }, ...选 })),
    ...(await db.entProjectInvoice.findMany({ where: { ...有效票, ...在收 }, ...选 })),
  ]));
  const 批 = await 看全部(() => 看已删(() => db.entPlatformSettleItem.findMany({
    where: { settle: 没作废, OR: [{ project: { deletedAt: { not: null } } }, { project: { customer: { deletedAt: { not: null } } } }] },
    select: { project: { select: { id: true, customerId: true, deletedAt: true, customer: { select: { deletedAt: true } } } } },
  })));
  const 客户 = new Set<string>();
  const 项目 = new Map<string, string>();
  const 价 = await 看全部(() => 看已删(() => db.entPriceLog.findMany({
    where: { ...低价, OR: [{ project: { deletedAt: { not: null } } }, { project: { customer: { deletedAt: { not: null } } } }] },
    select: { project: { select: { id: true, customerId: true, deletedAt: true, customer: { select: { deletedAt: true } } } } },
  })));
  for (const r of [...行, ...批, ...价]) {
    const p = r.project;
    if (!p) continue;
    项目.set(p.id, p.customerId);
    if (p.customer?.deletedAt) 客户.add(p.customerId);
  }
  return { 客户: [...客户], 项目: [...项目].map(([id, customerId]) => ({ id, customerId })) };
}
