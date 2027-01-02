/**
 * T-1752：单条客户 / 单个项目 /「全部交给」的离职交接带跨线确认。发起和接手人确认两处同一套范围和判断。
 * 平均交给按分到谁逐位接手人核，一张单各带自己那几条。原负责人在市场手里的、分线交接不走这里（仍按旧守卫）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 转客户范围 } from "@/lib/enterprise/carry-over-batch";
import { getBusiness } from "@/lib/business";
import { 停用分拣 } from "@/lib/biz-core/offboard-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { 组织 } from "@/lib/project-core/org-core";
import { 离职盖住的客户, 待确认 } from "@/lib/biz-core/handover-db";
import { 原负责人在市场手里 } from "./market-transfer";
import { 能发起跨线, 请上级转话 } from "./cross-line-transfer";
import { 交接跨线问题, 交接范围对象, type 交接范围, type 点名 } from "@/lib/biz-core/owner-same-line";
import { 两边都做 } from "@/lib/biz-core/owner-same-line-core";
import { 权限组织 } from "@/lib/biz-core/org";
import { 交接两线问题, type 交接线行 } from "./handover-line-filter";
import { 算跨线, 对确认, 缺确认话, type 线确认, type 跨线位, type 跨线范围 } from "@/lib/biz-core/cross-line-confirm";

export type 单条对象 = { 客户: string } | { 项目: string };
type Db = Prisma.TransactionClient;

export async function 范围of(db: Db, 对象: 单条对象, fromId: string, toId: string): Promise<跨线范围> {
  return "项目" in 对象 ? { 项目: [对象.项目] } : 转客户范围(db, [{ id: 对象.客户, salesOwnerId: fromId }], toId, []);
}

/**
 * 「全部交给」整批要核的范围：这批客户 + 随客户走的项目（和单条交客户同一把尺）。
 * 全部 = 没带筛选的整包：他名下挂在别人客户上的项目也跟着交，一样在内（别线的不留在离职人名下）。没开项目模式不带项目。界面预看用同一个
 */
export async function 整批范围(db: Db, 客户ids: readonly string[], 带项目: boolean, fromId: string, toId: string, 全部?: boolean): Promise<{ 客户: string[]; 项目: string[] }> {
  const 范围 = await 转客户范围(db, 客户ids.map((id) => ({ id, salesOwnerId: fromId })), toId, []);
  if (!带项目) return { 客户: 范围.客户, 项目: [] };
  if (!全部) return 范围;
  const 他的 = (await 看全部(() => 停用分拣(db, fromId, "转交", true))).项目;
  return { 客户: 范围.客户, 项目: [...new Set([...范围.项目, ...他的])] };
}

/**
 * 接手人「两边都做」（有业务角色、没设线）时旧守卫不该拒：按此刻的数据没有要确认业务线的才放行。
 * 别的情况（设了线、没业务角色、原负责人在市场手里、还有要确认的）原话照回
 */
export async function 交接跨线挡(toId: string, fromId: string, 范围: 交接范围, db: Db = prisma as Db, org?: 组织 | null, 点名?: 点名): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  const 话 = await 交接跨线问题(toId, 范围, db, o, 点名);
  if (!话 || !o || !两边都做(o, toId) || 原负责人在市场手里(o, fromId)) return 话;
  const { 客户, 项目 } = await 交接范围对象(范围, db);
  const 随 = await 整批范围(db, 客户, true, fromId, toId); // 随客户走的项目也要看
  return (await 算跨线(toId, { 客户: 随.客户, 项目: [...new Set([...随.项目, ...项目])] }, db, o)).some((x) => x.需确认) ? 话 : null;
}

/**
 * 发起时核。null = 不归这里管（非企业版、市场手里），调用方走旧守卫；
 * 拒 非空 = 一行都别写；放行时 确认 非空才写进单子的 lineConfirm
 */
export async function 发起核线确认(
  db: Db, org: 组织 | null, 我: string, fromId: string, toId: string, 对象: 单条对象, 确认: readonly 线确认[] | null | undefined,
): Promise<发起核果> {
  return 发起核(org, 我, fromId, async () => 算跨线(toId, await 范围of(db, 对象, fromId, toId), db, org), 确认);
}

type 发起核果 = { 拒: string } | { 拒: null; 确认: 线确认[] } | null;

async function 发起核(org: 组织 | null, 我: string, fromId: string, 取位们: () => Promise<跨线位[]>, 确认: readonly 线确认[] | null | undefined): Promise<发起核果> {
  if (!org || 原负责人在市场手里(org, fromId)) return null;
  const 位们 = await 取位们();
  const 要 = 位们.filter((x) => x.需确认);
  if (要.length && !能发起跨线(org, 我, fromId) && org.离职上级?.get(fromId) !== 我 /* 离职的人不在成员里，直属上级从这份认 */) return { 拒: 请上级转话 };
  const 话 = 对确认(位们, 确认);
  if (话 === 缺确认话) return { 拒: `还有 ${要.reduce((n, x) => n + x.对象.length, 0) - (确认?.length ?? 0)} 处要选业务线，没有发起` };
  return 话 ? { 拒: 话 } : { 拒: null, 确认: [...(确认 ?? [])] };
}

/** 「全部交给」发起事务里核。没带确认又没有要选的 = null（照旧守卫） */
export async function 发起带确认(
  db: Db, org: 组织 | null, 我: string, fromId: string, toId: string, 客户ids: readonly string[], 批: { 确认?: readonly 线确认[]; 带项目: boolean; 全部?: boolean },
): Promise<发起核果> {
  if (!批.确认?.length && !批.带项目) return null;
  const 核 = await 发起核(org, 我, fromId, async () => 算跨线(toId, await 整批范围(db, 客户ids, 批.带项目, fromId, toId, 批.全部), db, org), 批.确认);
  return 批.确认?.length || 核?.拒 != null ? 核 : null;
}

/** 去掉已在别的待确认交接里的客户：带筛选的整批发起时不交这些，预看和发起前的核也不能算上 */
export async function 未在等的(db: Db, fromId: string, ids: readonly string[]): Promise<string[]> {
  const 盖 = (await db.entHandover.findMany({ where: { kind: "离职", fromUserId: fromId, status: 待确认 }, select: { way: true, customerIds: true } })).map(离职盖住的客户);
  return ids.filter((id) => !盖.some((s) => s?.has(id)));
}

/** 整批预看用：和带确认发起同一套拒法（还没选的那句由界面处理）；null = 不归这里管 */
export const 整批预核 = (db: Db, org: 组织 | null, 我: string, fromId: string, toId: string, 客户ids: readonly string[], 带项目: boolean, 全部?: boolean): Promise<发起核果> =>
  发起核(org, 我, fromId, async () => 算跨线(toId, await 整批范围(db, 客户ids, 带项目, fromId, toId, 全部), db, org), null);

/** 「全部交给」发起前的挡：开了项目模式总按整批核（客户同线、只有项目别线也要先选）；没开的，旧守卫会拒或传了确认才核 */
export async function 整批挡(旧话: string | null, org: 组织 | null, 我: string, fromId: string, toId: string, 客户ids: readonly string[], 确认?: readonly 线确认[], 全部?: boolean): Promise<string | null> {
  const 带项目 = (await getBusiness()).projectMode === true;
  if (!旧话 && !确认?.length && !带项目) return null;
  const 核 = await 看全部(() => 发起核(org, 我, fromId, async () => 算跨线(toId, await 整批范围(prisma, await 未在等的(prisma, fromId, 客户ids), 带项目, fromId, toId, 全部), prisma, org), 确认));
  return 核 ? 核.拒 : 旧话;
}

/** 平均交给：接手人 → 分到的客户 */
export type 分到 = ReadonlyMap<string, readonly string[]>;

/** 旧守卫逐位接手人看：自己那批两条线都有、或和 TA 不同线 = 那句话；每人分到的都同线 = null（整批两条线也放行） */
export async function 平均旧挡(db: Db, org: 组织 | null, 分: 分到, 离职线: string | null | undefined, 行: ReadonlyMap<string, 交接线行>): Promise<string | null> {
  for (const [to, ids] of 分) {
    if (!ids.length) continue;
    const 话 = 交接两线问题(ids.map((id) => 行.get(id)!), 离职线, org, to) ?? (await 交接跨线问题(to, { 客户: [...ids] }, db, org));
    if (话) return 话;
  }
  return null;
}

/**
 * 平均交给按分到谁核确认（发起和预看同一个）。旧守卫放得过又没带确认、或非企业版 = null，照旧；市场手里的仍是旧守卫那句。
 * 放行时 各 = 每位接手人那张单要带的几条
 */
export async function 平均核线(
  db: Db, org: 组织 | null, 我: string, fromId: string, 分: 分到, 带项目: boolean, 确认: readonly 线确认[] | null | undefined,
  离职线: string | null | undefined, 行: ReadonlyMap<string, 交接线行>,
): Promise<null | { 位们: 跨线位[]; 拒: string; /** 选了线也发不了 */ 硬?: true; 各?: undefined } | { 位们: 跨线位[]; 拒: null; 各: Map<string, 线确认[]> }> {
  const 旧话 = await 平均旧挡(db, org, 分, 离职线, 行);
  if (!org || (!旧话 && !确认?.length && !带项目)) return null;
  if (原负责人在市场手里(org, fromId)) return 旧话 ? { 位们: [], 拒: 旧话, 硬: true } : null;
  const 位们: 跨线位[] = [], 归: [string, Set<string>][] = [];
  let 两线: string | null = null;
  for (const [to, ids] of 分) {
    if (!ids.length) continue;
    const 范围 = await 整批范围(db, ids, 带项目, fromId, to);
    归.push([to, new Set([...范围.客户.map((id) => `客户:${id}`), ...范围.项目.map((id) => `项目:${id}`)])]);
    const 他的位 = await 算跨线(to, 范围, db, org);
    // 按地址判是两条线、却没有一处可选的（标签空 / 暂不分配）：照旧请分两次交
    if (!他的位.some((x) => x.需确认)) 两线 ??= 交接两线问题(ids.map((id) => 行.get(id)!), 离职线, org, to);
    位们.push(...他的位);
  }
  if (两线) return { 位们, 拒: 两线, 硬: true };
  if (!旧话 && !确认?.length && !位们.some((x) => x.需确认 || x.拒话)) return null;
  const 核 = (await 发起核(org, 我, fromId, async () => 位们, 确认))!;
  if (核.拒 !== null) return { 位们, 拒: 核.拒 };
  return { 位们, 拒: null, 各: new Map(归.map(([to, 键]) => [to, 核.确认.filter((x) => 键.has(`${x.种}:${x.id}`))])) };
}

/** 放行且有确认条目才写进单子 */
export const 记确认 = (核: 发起核果): { lineConfirm?: string } => (核?.拒 === null && 核.确认.length ? { lineConfirm: JSON.stringify(核.确认) } : {});

/** 确认那一刻和发起时选的对不上：接手人刷新没用，要发起人重来 */
export const 交接线已变话 = "负责人或业务线在发起后被改过，请发起人撤回后重新交";

/**
 * 接手人确认时按此刻的数据重算。单上没有 lineConfirm = null（旧单照旧）。
 * 客户类按整张客户清单、「全部」按此刻分拣出的客户重算；已不归原负责人或进了公海的那几条确认丢掉（下面的转移照旧跳过）
 */
export async function 确认时核线确认(
  tx: Db, org: 组织 | null, h: { way: string | null; fromUserId: string; customerIds: string; projectIds: string; lineConfirm?: string | null }, toId: string, 带项目: boolean,
): Promise<{ 拒: string } | { 拒: null; 确认: 线确认[] } | null> {
  if (!h.lineConfirm || !org) return null;
  let 确认: 线确认[], 清单: string[];
  try {
    确认 = JSON.parse(h.lineConfirm) as 线确认[];
    清单 = JSON.parse(h.way === "项目" ? h.projectIds : h.customerIds) as string[];
  } catch { return { 拒: 交接线已变话 }; }
  if (!清单.length && h.way !== "全部") return { 拒: 交接线已变话 }; // 全部：可以一位客户没有、只有别人客户上的项目
  let 范围: 跨线范围;
  if (h.way === "项目") {
    const 还在手 = await 看全部(() => tx.project.findFirst({ where: { id: 清单[0], ownerId: h.fromUserId, deletedAt: null, result: null }, select: { pooledAt: true } }));
    if (!还在手 || 还在手.pooledAt) return { 拒: null, 确认: [] };
    范围 = { 项目: [清单[0]] };
  } else {
    const 还归 = h.way === "全部"
      ? (await 停用分拣(tx, h.fromUserId, "转交", true)).客户
      : (await 看全部(() => 分段查(清单, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId, pool: { is: null }, deletedAt: null }, select: { id: true } })))).map((c) => c.id);
    // 单子上确认过项目 = 照样带上（单条交客户没开项目模式也核项目）
    const 现 = await 整批范围(tx, 还归, 带项目 || 确认.some((x) => x.种 === "项目"), h.fromUserId, toId, h.way === "全部");
    const 在内 = { 客户: new Set(现.客户), 项目: new Set(现.项目) };
    确认 = 确认.filter((x) => 在内[x.种].has(x.id));
    范围 = 现;
  }
  const 话 = 对确认(await 算跨线(toId, 范围, tx, org), 确认);
  if (话 === 缺确认话) return { 拒: 交接线已变话 };
  return 话 ? { 拒: 话 } : { 拒: null, 确认 };
}

/** 单子上确认过线的项目：跟着这次交接走，不算「别线项目留下」 */
export const 确认过的项目 = (确认: readonly 线确认[] | null | undefined): string[] => (确认 ?? []).filter((x) => x.种 === "项目").map((x) => x.id);

/** 确认过线的另记一条换负责人操作记录（条线总管理撤回按它认「改过线」） */
export async function 记确认线审计(me: Parameters<typeof recordAudit>[0]["user"] & { id: string }, 交接: string, 从: string, 改线: readonly 线确认[], /** 发起的那位：线是 TA 选的 */ 选线人?: string): Promise<void> {
  await recordAudit({
    user: me, action: "assign", entity: "Customer", targets: { ids: await 确认线客户(改线) },
    summary: `确认接手「${从}」的离职交接时确认业务线 ${改线.length} 处`,
    detail: { 交接, salesOwnerId: me.id, 改线: 改线.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })), 确认人: me.id, ...(选线人 ? { 选线人 } : {}) },
  });
}

/** 上面那条记录用：涉及的客户 id（项目归到它的客户） */
async function 确认线客户(确认: readonly 线确认[], db: Pick<typeof prisma, "project"> = prisma): Promise<string[]> {
  const 项目 = 确认过的项目(确认);
  const 归 = await 看全部(() => 分段查(项目, (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { customerId: true } })));
  return [...new Set([...确认.filter((x) => x.种 === "客户").map((x) => x.id), ...归.map((p) => p.customerId)])];
}
