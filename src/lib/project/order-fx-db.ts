/**
 * 赢单日汇率的服务端（1217A-191）：进订单那一刻登记（同事务、不连网），事务提交后补取（取数在事务外，取不到不拦推进）；财务 / 系统管理员录并锁定；撤销结算确认时解锁。
 * 全部挂在回款汇率开关（随「财务管理」）后：关着不登记、不读、不写。取汇率一律经 payment-fx-db 的 取回款汇率（现有那一处），测试里注入假汇率源和时钟。
 * 退回再进订单：没确认的重置重取（日期换成再进那天），已确认的不动。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import type { FxDeps } from "@/lib/fx";
import { 默认币种 } from "@/lib/currency";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能填结算, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 回款汇率写 } from "@/lib/team-scope";
import { 回款汇率开着 } from "./payment-fx-switch";
import { 取回款汇率, 日字 } from "./payment-fx-db";
import { 能看合同 } from "./contracts-db";
import { 规整赢单汇率, 汇率已锁话, type 赢单汇率块, type 赢单汇率行 } from "./order-fx";

const 不能录话 = "只有财务或系统管理员能录赢单日汇率";
const 没开话 = "回款汇率没开，汇率功能用不了";
const 项目不在话 = "这个项目已经不在了，刷新看看";
type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
type 写人 = 谁 & { name?: string | null };
type 读库 = Pick<Prisma.TransactionClient, "entProjectFx">;

/** 写操作日志（动作名作参数传，和回款汇率那几条同写法；操作日志统计登记表不需要加行） */
async function 记日志(tx: Pick<Prisma.TransactionClient, "auditLog">, me: 写人, action: string, projectId: string, summary: string, detail: unknown, at: Date) {
  await tx.auditLog.create({ data: { userId: me.id, userName: me.name ?? "", action, entity: "Project", entityId: projectId, at, summary, detail: JSON.stringify(detail) } });
}

/** 这个项目合同 / 结算里出现的外币（项目上的合同币种、结算币种、有效合同行的币种） */
export async function 外币们(tx: Pick<Prisma.TransactionClient, "project" | "entProjectContract">, projectId: string): Promise<string[]> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { contractCurrency: true, settleCurrency: true } });
  if (!p) return [];
  const 行 = await tx.entProjectContract.findMany({ where: { projectId, status: "生效" }, select: { currency: true } });
  return [...new Set([p.contractCurrency, p.settleCurrency, ...行.map((x) => x.currency)].filter((c): c is string => !!c && c !== 默认币种))];
}

/**
 * 进订单那一刻（节点写入收口调，同事务）：每个外币一行，没确认的重置成「没取」+ 新日期，已确认的不动。不连网。
 * 开关关着 / 不是进订单 / 没有外币 = 什么都不做。返回有没有要补取的行
 */
export async function 登记赢单汇率(tx: Prisma.TransactionClient, projectId: string, 从: { phase: string }, 到: { phase: string }, 现在: Date): Promise<boolean> {
  if (!回款汇率开着() || 到.phase !== "订单" || 从.phase === "订单") return false;
  const 币们 = await 外币们(tx, projectId);
  const 日 = 日字(现在);
  for (const currency of 币们) {
    const 有 = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId, currency } } });
    if (有?.confirmedAt) continue;
    if (有) await tx.entProjectFx.update({ where: { id: 有.id }, data: { rate: null, day: 日, rateDay: null, source: "auto" } });
    else await tx.entProjectFx.create({ data: { projectId, currency, day: 日 } });
  }
  return 币们.length > 0;
}

/** 事务提交后补取：没率、没确认的行按各自的日期取；取不到留着「汇率没录」；写库带条件，不盖财务刚录的 */
export async function 补取赢单汇率(projectId: string, deps?: Partial<FxDeps>): Promise<number> {
  if (!回款汇率开着()) return 0;
  const 行们 = await prisma.entProjectFx.findMany({ where: { projectId, rate: null, confirmedAt: null } });
  let 取到 = 0;
  for (const r of 行们) {
    const 取 = await 取回款汇率(r.currency, r.day, deps);
    if (!取.ok || 取.列.fxRate === null) continue;
    const 列 = 取.列;
    const 赢 = await 回款汇率写(() => prisma.entProjectFx.updateMany({ where: { id: r.id, rate: null, confirmedAt: null }, data: { rate: 列.fxRate, rateDay: 列.fxRateDay, source: "auto" } }));
    取到 += 赢.count;
  }
  return 取到;
}

/** 节点改完后的收尾（db.ts 的 改节点 调）：进了订单就补取；任何错误都吞掉，不拦推进 */
export async function 进订单补取<T>(projectId: string, 结: T): Promise<T> {
  try {
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { phase: true } });
    if (p?.phase === "订单") await 补取赢单汇率(projectId);
  } catch { /* 取不到不拦推进，行里写着「汇率没录」 */ }
  return 结;
}

/** 财务 / 系统管理员录（或确认自动取到的）汇率并锁定；已锁定拒改（撤销结算确认后才能再录）；写操作日志 */
export async function 录赢单汇率(me: 写人, projectId: string, currency: string, rate: unknown, 现在: Date = new Date()): Promise<{ ok: true; projectId: string; rate: number } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  const 好 = 规整赢单汇率(rate);
  if ("error" in 好) return 拒(好.error);
  await 视图写拦("EntProjectFx.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能录话);
  return 回款汇率写(() => 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } });
    if (!p || p.deletedAt) return 拒(项目不在话);
    if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能录话);
    const r = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: String(currency ?? "") } } });
    if (!r) return 拒("这个币种没有要录的汇率，刷新看看");
    if (r.confirmedAt) return 拒(汇率已锁话);
    const 赢 = await tx.entProjectFx.updateMany({ where: { id: r.id, confirmedAt: null }, data: { rate: 好.rate, source: r.rate === 好.rate && r.source === "auto" ? "auto" : "manual", confirmedById: me.id, confirmedAt: 现在 } });
    if (!赢.count) return 拒(汇率已锁话);
    await 记日志(tx, me, "order-fx-confirm", p.id, `录了赢单日汇率并锁定：1 ${r.currency} = ${好.rate} 元（${p.name}）`, { 币种: r.currency, 改前: { rate: r.rate, source: r.source }, 改后: { rate: 好.rate }, 日: r.day }, 现在);
    return { ok: true as const, projectId: p.id, rate: 好.rate };
  }));
}

/** 财务 / 系统管理员点「重取」：身份和录一样判，再补取没率没确认的行；取不到回 取到: false */
export async function 重取赢单汇率(me: 写人, projectId: string, deps?: Partial<FxDeps>): Promise<{ ok: true; 取到: boolean } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  await 视图写拦("EntProjectFx.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能录话);
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } });
  if (!p || p.deletedAt) return 拒(项目不在话);
  if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能录话);
  return { ok: true, 取到: (await 补取赢单汇率(p.id, deps)) > 0 };
}

/** 撤销结算确认时顺手解锁（同事务）：确认人 / 时刻清掉，汇率值留着，财务可重新确认 */
export async function 解锁赢单汇率(tx: Pick<Prisma.TransactionClient, "entProjectFx">, projectId: string): Promise<number> {
  const r = await tx.entProjectFx.updateMany({ where: { projectId, confirmedAt: { not: null } }, data: { confirmedAt: null, confirmedById: null } });
  return r.count;
}

/**
 * 项目详情给界面的块：调用方已确认「能看金额」（钱不给的不调）；开关关着 / 没有外币行 = undefined。能录 = 财务名单 + 系统管理员。
 * 看不到金额的人调用方不调，所以他们的返回里没有这一块
 */
export async function 读赢单汇率(db: 读库, me: 谁, org: 组织 | null, projectId: string, 叫: (id: string | null) => string | null): Promise<赢单汇率块 | undefined> {
  if (!回款汇率开着()) return undefined;
  const 行 = await db.entProjectFx.findMany({ where: { projectId }, orderBy: { currency: "asc" } });
  if (!行.length) return undefined;
  const 出: 赢单汇率行[] = 行.map((r) => ({ currency: r.currency, rate: r.rate, day: r.day, rateDay: r.rateDay, source: r.source === "manual" ? "manual" : "auto", 确认人: r.confirmedAt ? 叫(r.confirmedById) : null, 确认于: r.confirmedAt ? r.confirmedAt.toISOString() : null }));
  return { 行: 出, 能录: 能填结算(me, org) || 是系统管理员(me, org) };
}
