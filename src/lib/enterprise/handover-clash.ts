/** 离职交接发起前查撞车（offboard-handover.ts 三个发起入口在事务里调） */
import type { Prisma } from "@/generated/prisma";
import { 待确认, 离职范围of, 离职盖住的客户, 离职盖住的项目, 是分线行, 分线记 } from "@/lib/biz-core/handover-db";

export type 待确认行 = { id: string; way: string | null; counts: string | null; toUserId: string; customerIds: string; projectIds: string };

/** 有一笔分线行在等时，再点分线或「全部交给」回的话；没有 = null */
export async function 分线在等话(tx: Prisma.TransactionClient, 行们: { way: string | null; toUserId: string; counts: string | null }[]): Promise<string | null> {
  const h = 行们.find((x) => 是分线行(x.way));
  if (!h) return null;
  // 带线索、渠道的那一笔不在等了：这两样没有单条入口，平均也不带
  const 尾 = 行们.some((x) => 是分线行(x.way) && 分线记(x.counts).其余) ? "" : "。还有线索、渠道的，等这笔确认后再交";
  const 名 = (await tx.user.findUnique({ where: { id: h.toUserId }, select: { name: true } }))?.name ?? "接手人";
  return `还有${分线记(h.counts).线}这一笔在等 ${名} 确认：其余的可以单条交或平均移交；要重新按两条线一起交，先撤回在等的这笔${尾}`;
}

/**
 * 和这位离职成员已有的待确认交接撞没撞（同一位客户、同一个项目不能同时交给两个人，P-转-05 / X-38 的「不能重复交」）：
 *   已有「全部」（含办离职时发起的老行）在等 = 什么都不能再发起；要发起「全部」时还有单条在等 = 先等确认或撤回；
 *   单条交客户 / 交项目撞上同一位 / 同一个 = 不让。返回那句话，没撞 = null
 */
export async function 撞了(tx: Prisma.TransactionClient, fromId: string, 要: { 范围: "客户"; id: string } | { 范围: "项目"; id: string } | { 范围: "全部" }): Promise<string | null> {
  const 行们: 待确认行[] = await tx.entHandover.findMany({ where: { kind: "离职", fromUserId: fromId, status: 待确认 }, select: { id: true, way: true, counts: true, toUserId: true, customerIds: true, projectIds: true } });
  if (!行们.length) return null;
  const 名 = async (id: string) => (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "接手人";
  const 整包 = 行们.find((h) => 离职范围of(h.way) === "全部" && !是分线行(h.way));
  if (整包) return `TA 名下的已经全部交给 ${await 名(整包.toUserId)}、在等确认：先撤回这笔，或等对方确认`;
  if (要.范围 === "全部") return (await 分线在等话(tx, 行们)) ?? `TA 还有 ${行们.length} 笔单条交接在等接手人确认：等对方确认或撤回后再全部交给`;
  const 撞 = 行们.find((h) => (要.范围 === "客户" ? 离职盖住的客户(h) : 离职盖住的项目(h))?.has(要.id));
  return 撞 ? `${要.范围 === "客户" ? "这位客户" : "这个项目"}已经交给 ${await 名(撞.toUserId)}、在等确认，不能重复交` : null;
}
