/** 从 lib/project/db 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 同名们, 本套位置, 字典of } from "@/lib/project-core/nodes";
import { 有规矩 } from "@/lib/house-rules";
import { 仅记录用的, 是仅记录用 } from "@/lib/project-core/system-created";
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
export const 隐藏潜客培育不能进 = "已隐藏潜客培育，不能改到潜客培育：请用跟进计划 / 待办代替";

/** 企业版（V3.5.1）：项目负责人本人或系统管理员能删（进回收站）；别人不再跟进就终止进程 */
export const 项目不能删提示 = "只有项目负责人本人或系统管理员能删除；不再跟进请终止进程";

/** 这位客户名下还有几个项目（删客户前问：有项目的先删项目） */
export async function 客户的项目数(customerIds: string[], db: Prisma.TransactionClient = prisma): Promise<Map<string, number>> {
  if (!customerIds.length) return new Map();
  const rows = await db.project.groupBy({ by: ["customerId"], where: { customerId: { in: customerIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.customerId, r._count._all]));
}

/** 能进公海的阶段：线索、商机；订单阶段不能放 */
export const 能进公海的阶段 = ["线索", "商机"] as const;

/**
 * 手上的项目数（企业版持有上限按这个算）：线索 / 商机阶段、还在走（没结局）、不在公海。
 * 不管怎么到手的——自己建的、领的、被指派的、自动分配的——都算；待分配（awaitAssignAt 有值，建的人只是占着负责人那一格）的不算
 */
/** 算持有的项目（同 超上限 的口径）：还在跟、不在公海、不是待分配、线索 / 商机阶段 */
// 仅记录用的（X-147，还停在潜客培育）不算在推，不占持有数。
// 导出共用：设置「持有上限」卡的「手上 N 个」/ 到上限人数、开关总览「到上限人数」都按 ownerId groupBy 这一份，不再各写一份条件
// 待认领（pending-claim.ts，客户 E-564 第 3、4 条）：11-17 补建批次里没人真接手的，不算持有，现算、不存标记；「待认领 N」单列看得见（各人待认领数）
export const 算持有底 = { pooledAt: null, result: null, awaitAssignAt: null, phase: { in: [...能进公海的阶段] }, NOT: 仅记录用的 };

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
export class 整批超上限 extends Error {
  constructor(readonly 话: string) {
    super(话);
  }
}

/** 跑一段整批的事务：超了上限（整批超上限）回 { 超: 话 }，别的错照抛 */
export async function 整批或不做<T>(跑: () => Promise<T>): Promise<{ ok: true; 值: T } | { ok: false; 超: string }> {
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
export async function 将回收提醒跟着换人(tx: Prisma.TransactionClient, p: { name: string; node: string; customerId: string }, 原: string | null, 新: string): Promise<number> {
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
export const 入组申请状态 = "APPLYING";

export const 入组申请有效天 = 7;

const 申请有效毫秒 = 入组申请有效天 * 24 * 3600 * 1000;

export const 申请已过期 = (createdAt: Date, 现在 = Date.now()) => 现在 - createdAt.getTime() > 申请有效毫秒;

const 原下一步头 = "原下一步：";

/** 换节点前项目上的下一步，写进节点变更备注的那句；没有下一步 = null */
export function 原下一步备注(p: { nextStepText?: string | null; nextStepAt?: Date | null }): string | null {
  const 字 = p.nextStepText?.trim() || "";
  const 时 = p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD HH:mm") : "";
  if (!字 && !时) return null;
  return 原下一步头 + [字, 时].filter(Boolean).join(" · ");
}

export type 谁 = { id: string; role: string };
/**
 * 项目公海里的项目谁都看得到（才能领），但客户可能是同事的：客户名、公司、联系人、沟通内容这时都不给，
 * 领了（成了负责人）再看（质量审 10-23）。看得到这位客户（自己的、客户公海里的、老板 / 主管、开了互看）照常给
 */
export function 露客户(me: { id: string }, p: { customerId: string; ownerId: string; pooledAt?: Date | null }, 看得到的: ReadonlySet<string>): boolean {
  return 看得到的.has(p.customerId) || (!p.pooledAt && p.ownerId === me.id);
}
/**
 * 记转让 写的那一行；一次转很多个（停用成员）时拼好用 createMany 一起写。
 * at 不传按库里默认（现在）；进公海传 pooledAt 那一刻，和关待办的 doneAt 对得上（出公海按这个认那一批，carry-tasks.ts）
 */
export function 转让痕(
  p: { id: string; phase: string; node: string; result: string | null },
  操作人: string, 从: string | null, 到: string | null,
  kind: "transfer" | "pool-release" | "pool-claim" = "transfer",
  reason: string | null = null,
  at?: Date,
) {
  // 节点、结局写新名（企业版 10-31 改名：库里存着旧名的项目按 本套位置 对上）
  const 现 = 本套位置(p, 字典of(有规矩("项目")));
  return {
    projectId: p.id, userId: 操作人, kind, fromOwnerId: 从, toOwnerId: 到, reason, ...(at ? { at } : {}),
    fromPhase: 现.phase, fromNode: 现.node, fromResult: 现.result ?? null,
    toPhase: 现.phase, toNode: 现.node, toResult: 现.result ?? null,
  };
}
/** 算不算持有要的几样（source / node 不给 = 不是仅记录用） */
export type 持有判定项目 = { phase: string; result: string | null; node?: string | null; source?: string | null; id?: string };
/**
 * 算一个持有 再加一道：给了 id 的项目，补建批次里没人接手的（待认领，现算）也不算。核上限、领取、分配进手前用这个，
 * 和 持有数（排待认领）两边一致；没给 id（新建的项目）照 算一个持有
 */
export async function 算一个持有含待认领(db: Pick<Prisma.TransactionClient, "project">, p: 持有判定项目): Promise<boolean> {
  if (!算一个持有(p)) return false;
  if (!p.id) return true;
  return (await 看全部(() => db.project.count({ where: { id: p.id, ...待认领条件() } }))) === 0;
}
/**
 * 这一个项目进手算不算持有（同 算持有 / 算持有的项目 的口径，在内存里判）：线索 / 商机阶段、没结局、不是仅记录用（X-147 待定 5：
 * 持有数排掉了仅记录用的，单个指派 / 领取核上限时它也不 +1，两边一致）
 */
export function 算一个持有(p: 持有判定项目): boolean {
  if (p.result || !(能进公海的阶段 as readonly string[]).includes(p.phase)) return false;
  return !是仅记录用({ source: p.source ?? null, phase: p.phase, node: p.node ?? null });
}
/** 超了持有上限的提示末尾：超了几个、找谁放宽（持有上限只有系统管理员能在设置里改；写角色名不写人名，客户 11-29） */
export function 超了找谁话(超: number): string {
  return `（这次会超出 ${超} 个；要放宽持有上限，请找系统管理员）`;
}
/** 整批超上限那句里的动词：领（自己领）、接（分给他）、分配（接待分配、建项目指派）、交接（确认交接、离职交接看板） */
export type 整批动作 = "领" | "接" | "分配" | "交接";
/**
 * 超了持有上限整批没做的那句：上限多少、现在名下多少、这次要进多少、最多还能进多少。
 * 尾：「超了上限，」后面那半句（这次什么没做、接下来怎么办），不给 = 「这一批一个都没X，先推进或放回一些，或者少选几个再X」
 */
export function 整批超上限话(谁: string, 起: { 上限: number; 有: number }, 要: number, 动作: 整批动作 = "接", 尾?: string): string {
  const 剩 = Math.max(0, 起.上限 - 起.有);
  return `${谁}名下现在有 ${起.有} 个线索 / 商机阶段的项目，持有上限 ${起.上限} 个，这次要${动作} ${要} 个，最多还能${动作} ${剩} 个；超了上限，${尾 ?? `这一批一个都没${动作}，先推进或退回一些，或者少选几个再${动作}`}${超了找谁话(起.有 + 要 - 起.上限)}`;
}
export async function 抛整批超上限(
  tx: Pick<Prisma.TransactionClient, "user">, 起: { userId: string; 上限: number; 有: number }, 要: number, 动作: 整批动作, 尾?: string,
): Promise<never> {
  const 谁 = (await tx.user.findUnique({ where: { id: 起.userId }, select: { name: true } }))?.name ?? "这位成员";
  throw new 整批超上限(整批超上限话(谁, 起, 要, 动作, 尾));
}
/**
 * 写之前在同一个事务里核（M-公海-18）：给只算一部分进手项目的地方用——接待分配只数同事待分配的、建项目指派只数新建的 1 个 + 市场转客户带的同事待分配的，
 * 原负责人自己的项目跟着客户走算持有但不拦（超了记超上限标记，记随转超上限），写完再数会把那些也算进去、拦多了。进 由调用方在同一个事务里、写之前数好；
 * 事务一个接一个跑，数的时候并发的那次要么还没开始、要么已经写完，不会两次都过
 */
export async function 写前核上限(
  tx: Pick<Prisma.TransactionClient, "user">, 起: { userId: string; 上限: number; 有: number } | null, 进: number, 动作: 整批动作, 尾?: string,
): Promise<void> {
  if (!起 || 进 <= 0 || 起.有 + 进 <= 起.上限) return;
  await 抛整批超上限(tx, 起, 进, 动作, 尾);
}
