/** 持有上限：数持有、超没超（从 project/db 下沉，T-1798） */
import { Prisma } from "@/generated/prisma";
import { 持有上限of, type 组织规则 } from "@/lib/project-core/org-rules";
import { 有规矩 } from "@/lib/house-rules";
import { 待审批的项目ids } from "@/lib/biz-core/release-cap-pending";
import { 仅记录用的 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { getSetting } from "@/lib/settings";
import { 看全部 } from "@/lib/team-scope";
import { 算持有底, type 持有判定项目, 抛整批超上限, 超了找谁话, type 整批动作, type 谁, 算一个持有含待认领 } from "@/lib/project-core/db";

export function 算持有() {
  return { ...算持有底, NOT: [仅记录用的, 待认领条件()] };
}
export async function 持有数(db: Pick<Prisma.TransactionClient, "project">, userId: string): Promise<number> {
  // 数的是 userId 手上真有几个，不按谁在看限定（11-03 A3-1：市场管理分配时看不到别人名下的，少数了、突破上限）
  // E-615：挂着待审批放回的线索不计入持有（批了进公海、驳回后才重新算）
  const 挂 = await 待审批的项目ids(db as unknown as Pick<Prisma.TransactionClient, "entReleaseCap" | "project">, userId);
  return 看全部(() => db.project.count({ where: { ownerId: userId, ...算持有(), ...(挂.length ? { id: { notIn: 挂 } } : {}) } }));
}
/** 几个人各自持有几个（同 持有数 的口径，一次查完）：公海「分配给同事」选人框写「n / 上限」、满了置灰用（只读） */
export async function 各人持有数(db: Pick<Prisma.TransactionClient, "project">, userIds: readonly string[]): Promise<Record<string, number>> {
  const 们 = [...new Set(userIds)];
  const 数: Record<string, number> = Object.fromEntries(们.map((id) => [id, 0]));
  if (!们.length) return 数;
  const 挂 = await 待审批的项目ids(db as unknown as Pick<Prisma.TransactionClient, "entReleaseCap" | "project">);
  const 组 = await 看全部(() => db.project.groupBy({ by: ["ownerId"], where: { ownerId: { in: 们 }, ...算持有(), ...(挂.length ? { id: { notIn: 挂 } } : {}) }, _count: { _all: true } }));
  for (const g of 组) if (g.ownerId) 数[g.ownerId] = g._count._all;
  return 数;
}
/**
 * 再把这个项目给 userId 会不会超持有上限：超了返回一句报错，没超 / 不是企业版 / 没开上限 / 这个项目不算持有（订单阶段、有结局）返回 null。
 * 拦领取、拦指派（改负责人、建档时负责人选别人）、自动分配也调这个；自己建档、直接转客户时原负责人自己的项目跟着走、直接离职不拦。
 * 一次进好几个的（领多项目的公海客户、确认交接、接待分配）走 超上限n（M-公海-18）。
 * 规则在进事务前读好传进来：事务占着库的唯一连接，事务里再走 getSetting 会等到超时
 */
export async function 超上限(
  db: Pick<Prisma.TransactionClient, "project" | "user">,
  规则: 组织规则,
  userId: string,
  p: 持有判定项目,
): Promise<string | null> {
  if (!有规矩("项目")) return null;
  if (!(await 算一个持有含待认领(db, p))) return null;
  return 超上限n(db, 规则, userId, 1);
}
/**
 * 一次再给 userId 进 进 个算持有的项目，会不会超持有上限（同 超上限 的算法，进 = 1 时报错一字不差）。
 * 11-09 M-公海-18：领多项目的公海客户、确认交接、接待分配（客户换人带走同事待分配的项目）这三处一次进好几个，用这个拦
 */
export async function 超上限n(
  db: Pick<Prisma.TransactionClient, "project" | "user">,
  规则: 组织规则,
  userId: string,
  进: number,
): Promise<string | null> {
  if (!有规矩("项目") || 进 <= 0) return null;
  const 上限 = 持有上限of(规则, userId);
  if (上限 === null) return null;
  const 有 = await 持有数(db, userId);
  if (有 + 进 <= 上限) return null;
  const 谁 = (await db.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "这位成员";
  if (进 === 1) return `${谁}手上已经有 ${有} 个线索 / 商机阶段的项目，到持有上限（${上限} 个）了，先推进或退回一些再接${超了找谁话(有 + 进 - 上限)}`;
  return `${谁}手上已经有 ${有} 个线索 / 商机阶段的项目，再接这 ${进} 个就超持有上限（${上限} 个）了，先推进或退回一些再接${超了找谁话(有 + 进 - 上限)}`;
}
/** 动手前记下：上限、名下原有几个。不是企业版 / 没开上限 / 这位不限 = null（不核） */
export async function 持有上限起点(
  db: Pick<Prisma.TransactionClient, "project">, 规则: 组织规则, userId: string,
): Promise<{ userId: string; 上限: number; 有: number } | null> {
  if (!有规矩("项目")) return null;
  const 上限 = 持有上限of(规则, userId);
  if (上限 === null) return null;
  return { userId, 上限, 有: await 持有数(db, userId) };
}
/** 全部写完再数（同一个事务里）：比原来多了、又超了上限就抛 整批超上限（调用方让事务回滚、回这句话） */
export async function 整批核上限(
  tx: Pick<Prisma.TransactionClient, "project" | "user">, 起: { userId: string; 上限: number; 有: number } | null, 动作: 整批动作 = "接", 尾?: string,
): Promise<void> {
  if (!起) return;
  const 现 = await 持有数(tx, 起.userId);
  if (现 <= 起.有 || 现 <= 起.上限) return;
  await 抛整批超上限(tx, 起, 现 - 起.有, 动作, 尾);
}
