/**
 * 「公海按业务线」开着时，客户带着名下公海项目走（领取、分配、转让、市场转、整包出公海）只带接手人这条线的，别线的留在公海
 * （P-公海-21 / P-公海-28 / P-公海-31，E-494 S8、E-515；旧 r9 / r10 的做法接回新结构）。开关关着、非企业版、接手人没设业务线：返回 null = 不筛，与没有这条之前完全一致。
 *
 * 判线同 pool-line-guard.ts（项目属线条件）；判不出线的（标签空、从没进过公海）按 公海按线拦 的口径放行 = 照带（X-189 未决，要改成「留公海」只改 判不出照带 一处）。
 * 事务里不能走 getSetting / 权限组织（缓存失效会走全局连接，事务占着唯一连接会等到超时），这里只读传进来的 db。
 */
import type { Prisma } from "@/generated/prisma";
import { 公海按线开关key } from "@/lib/pool-by-line-switch";
import { 是业务线 } from "@/lib/biz-core/assign-line";
import { 项目属线条件, 项目说不清线 } from "@/lib/biz-core/line-viewer";
import type { 业务线 } from "@/lib/role-policy";

export type 带线 = { 线: 业务线; 外贸们: string[] };
type 读库 = Pick<Prisma.TransactionClient, "setting" | "entMember">;

/** 判不出线的公海项目随客户带不带（X-189 未决：现按「放行」照带） */
export const 判不出照带 = true;

export async function 读带线(db: 读库, 接手人: string | null | undefined, 无视开关 = false): Promise<带线 | null> {
  if (!接手人) return null; // 非企业版没有这行设置 / 成员表，开关读出来就是关
  // 无视开关：转客户带走公海项目只带接手人本线的（E-1238-回 三.3，1212A-70b），不看「公海按业务线」开关；领取、整包出公海照旧看开关
  if (!无视开关) {
    const 行 = await db.setting.findUnique({ where: { key: 公海按线开关key }, select: { value: true } });
    let 开 = false;
    try { 开 = !!行 && JSON.parse(行.value) === true; } catch { 开 = false; }
    if (!开) return null;
  }
  const 我 = await db.entMember.findUnique({ where: { userId: 接手人 }, select: { line: true } });
  if (!我 || !是业务线(我.line)) return null;
  const 外 = await db.entMember.findMany({ where: { line: "外贸" }, select: { userId: true } });
  return { 线: 我.line, 外贸们: 外.map((x) => x.userId) };
}

/** 本线（或判不出照带时的判不出）的公海项目 where；别线的 = 它的反面，用「全部 − 本线」在内存里减，避开 NOT 遇 NULL */
export function 公海项目带线条件(x: 带线): Prisma.ProjectWhereInput {
  const 本线 = 项目属线条件(x.线, x.外贸们) as Prisma.ProjectWhereInput;
  return 判不出照带 ? { OR: [本线, 项目说不清线 as Prisma.ProjectWhereInput] } : 本线;
}
