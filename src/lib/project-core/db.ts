/** 从 lib/project/db 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 同名们 } from "@/lib/project-core/nodes";
import { 有规矩 } from "@/lib/house-rules";
import { 仅记录用的 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 将回收提醒头 } from "@/lib/project-core/timeout";
import { dayjs } from "@/lib/utils";
import { 看全部 } from "@/lib/team-scope";

/**
 * 改节点：往前只能一步一步走，往后随便退（nodes.ts 改节点问题；企业版按企业版字典，跨阶段不能退），点结局也走这里。每改一次记一行 ProjectNodeLog。
 * 有结局记下 closedAt，回到进行中（= 从异常状态恢复、从丢单捡回来）清掉。
 * 进异常状态要选一个在用的异常类别，备注可空；类别和备注只在异常状态时留在项目上，节点变更里永远留着。
 * 企业版点线索流失、丢单要写原因（第四个参数的 备注），只记在节点变更里
 */
/** 隐藏潜客培育开着时往潜客培育改节点的拒绝话（改节点、判 MQL 共用） */
export export const 隐藏潜客培育不能进 = "已隐藏潜客培育，不能改到潜客培育：请用跟进计划 / 待办代替";

/** 企业版（V3.5.1）：项目负责人本人或系统管理员能删（进回收站）；别人不再跟进就终止进程 */
export export const 项目不能删提示 = "只有项目负责人本人或系统管理员能删除；不再跟进请终止进程";

/** 这位客户名下还有几个项目（删客户前问：有项目的先删项目） */
export async function 客户的项目数(customerIds: string[], db: Prisma.TransactionClient = prisma): Promise<Map<string, number>> {
  if (!customerIds.length) return new Map();
  const rows = await db.project.groupBy({ by: ["customerId"], where: { customerId: { in: customerIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.customerId, r._count._all]));
}

/** 能进公海的阶段：线索、商机；订单阶段不能放 */
export export const 能进公海的阶段 = ["线索", "商机"] as const;

/**
 * 手上的项目数（企业版持有上限按这个算）：线索 / 商机阶段、还在走（没结局）、不在公海。
 * 不管怎么到手的——自己建的、领的、被指派的、自动分配的——都算；待分配（awaitAssignAt 有值，建的人只是占着负责人那一格）的不算
 */
/** 算持有的项目（同 超上限 的口径）：还在跟、不在公海、不是待分配、线索 / 商机阶段 */
// 仅记录用的（X-147，还停在潜客培育）不算在推，不占持有数。
// 导出共用：设置「持有上限」卡的「手上 N 个」/ 到上限人数、开关总览「到上限人数」都按 ownerId groupBy 这一份，不再各写一份条件
// 待认领（pending-claim.ts，客户 E-564 第 3、4 条）：11-17 补建批次里没人真接手的，不算持有，现算、不存标记；「待认领 N」单列看得见（各人待认领数）
export export const 算持有底 = { pooledAt: null, result: null, awaitAssignAt: null, phase: { in: [...能进公海的阶段] }, NOT: 仅记录用的 };

/** 算持有的项目条件（同 持有数 去掉 ownerId / awaitAssignAt）：线索 / 商机阶段、没结局 */
export function 算持有的项目() {
  return { result: null, phase: { in: [...能进公海的阶段] as string[] }, NOT: [仅记录用的, 待认领条件()] };
}

/**
 * 一次领 / 分好几个（批量领公海、批量分公海、客户带着几个项目）超了持有上限就整批不做（M-公海-18，11-10 用户定）：
 * 在同一个事务里，动手前 持有上限起点 记下名下原有几个，全部写完再 整批核上限 数一遍：比原来多了、又超了上限就抛 整批超上限，
 * 整个事务回滚，一个都没进手。并发的两次领取：SQLite 写事务一个接一个跑（check-then-write.ts），后到的那次数的时候先到的已经写完，整批失败。
 * 写完再数而不是先估：带过来几个（客户名下公海项目、连带的、同事待分配的）以真改了的为准，不会估多估少
 */
export export class 整批超上限 extends Error {
  constructor(readonly 话: string) {
    super(话);
  }
}

/** 跑一段整批的事务：超了上限（整批超上限）回 { 超: 话 }，别的错照抛 */
export export async function 整批或不做<T>(跑: () => Promise<T>): Promise<{ ok: true; 值: T } | { ok: false; 超: string }> {
  try {
    return { ok: true, 值: await 跑() };
  } catch (e) {
    if (e instanceof 整批超上限) return { ok: false, 超: e.话 };
    throw e;
  }
}

/**
 * 企业版（11-03 A2-3）：项目换负责人，原负责人那条「再不跟进，X 日会自动回到项目公海」的提醒（自救任务）跟着项目给新负责人，
 * 不留在原负责人那、也不被「不带待办」关掉——所以在 换负责人待办 之前调。认法同 勾掉将回收提醒（项目名 + 节点开头、挂这位客户、没勾）。
 * 回收日还在不在明天以内，调用方记完转让痕以后用 勾掉将回收提醒 再算（事务里读不了规则的，如 转项目，只交不算）
 */
export export async function 将回收提醒跟着换人(tx: Prisma.TransactionClient, p: { name: string; node: string; customerId: string }, 原: string | null, 新: string): Promise<number> {
  if (!有规矩("项目") || !原 || 原 === 新) return 0;
  const r = await 看全部(() => tx.task.updateMany({
    where: { ownerId: 原, customerId: p.customerId, done: false, OR: 同名们(p.node).map((n) => ({ title: { startsWith: 将回收提醒头(p.name, n) } })) },
    data: { ownerId: 新 },
  }));
  return r.count;
}

/* ───────────── 教练申请入组（12-03，客户原话：教练可被邀请入组，也可申请入组） ─────────────
 * 不另建表：申请 = ProjectMember 一行，inviteStatus = "APPLYING"（userId = 申请人，invitedById 空）。
 * 其余代码都只认 JOINED（权限项目选、列表、提成），APPLYING 在批准前不算组员、不影响任何看的 / 写的范围。
 * 7 天没批自动作废：读的时候按 createdAt 判（过期的当没有），再申请时原行重置；同一人同一项目只有一行 = 同一时间只留一条待批。
 */
export export const 入组申请状态 = "APPLYING";

export export const 入组申请有效天 = 7;

const 申请有效毫秒 = 入组申请有效天 * 24 * 3600 * 1000;

export export const 申请已过期 = (createdAt: Date, 现在 = Date.now()) => 现在 - createdAt.getTime() > 申请有效毫秒;

const 原下一步头 = "原下一步：";

/** 换节点前项目上的下一步，写进节点变更备注的那句；没有下一步 = null */
export export function 原下一步备注(p: { nextStepText?: string | null; nextStepAt?: Date | null }): string | null {
  const 字 = p.nextStepText?.trim() || "";
  const 时 = p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD HH:mm") : "";
  if (!字 && !时) return null;
  return 原下一步头 + [字, 时].filter(Boolean).join(" · ");
}
