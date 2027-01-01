/**
 * 撞上公海客户那一句「可去公海领取」按能不能领换说法（1214A p1，查重页、建档撞号、首页查重框、AI 建档话、保存时撞号共用这一处）：
 *   - 能领 = 服务端 领取 同一把尺 能领公海；市场成员（渠道运营、市场管理）和总管理在公海页领不了，只在查重那条路按号能领（查重可领）
 *   - 都不是（拿不到号时的市场成员、项目运营、教练、只读管理员、没业务角色…）：换成「请找销售或销售管理领取」
 * 只换 查重提示.公海待捞 这一句；别的话（已标无效、原负责人退回…）原样不动
 */
import { 号键 } from "@/lib/phone";
import { 查重提示, 是号码类型 } from "@/lib/biz-core/contact-format";
import { 查重可领 } from "./dedupe-claim";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能领公海, type 谁 } from "@/lib/biz-core/permissions";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 按进公海记录定来由, 退回叫法 } from "@/lib/project-core/pool-rules";
import { 分段查 } from "@/lib/sql-chunk";

/** 已经知道能不能领（调用方自己算过）时用：不能领 + 是公海待捞那一句 → 换说法 */
export function 公海提示按能领(提示: string, 能领: boolean): string {
  return !能领 && 提示 === 查重提示.公海待捞 ? 查重提示.公海待捞找人 : 提示;
}

export type 撞的号 = { 类型: string; 值: string; 键?: string };

/**
 * 保存时撞号用：能领公海（服务端 领取 同一把尺）就原话；
 * 市场成员、总管理在公海页领不了，只在查重那条路（自动分配）按号能领：拿得到号就按 查重可领 判（和查重页、AI 建档一个说法），拿不到号只按 能领公海 判
 */
export async function 公海话按角色(提示: string, me: 谁, 号?: 撞的号): Promise<string> {
  if (提示 !== 查重提示.公海待捞) return 提示;
  const org = await 权限组织();
  if (能领公海(me, org)) return 提示;
  const 类型 = 是号码类型(号?.类型) ? 号.类型 : "手机号";
  const 能 = 号?.值 ? await 查重可领(me.id, { 类型, 值: 号.值, 键: 号.键 ?? 号键(号.值) }) : false;
  return 公海提示按能领(提示, 能);
}

/** 线索公海分配时原负责人回避那一句（T-0983 余项）：按这个项目最近一次进公海是谁动的手说，上级代退、超时收的不说成他退的。一批一次查 */
export async function 回避分配话们(projectIds: readonly string[], 我id: string): Promise<Map<string, string>> {
  const 痕们 = await 看全部(() => 分段查(projectIds, (段) => prisma.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { projectId: true, userId: true, reason: true } })));
  const 最近 = new Map<string, (typeof 痕们)[number]>();
  for (const 痕 of 痕们) if (!最近.has(痕.projectId)) 最近.set(痕.projectId, 痕);
  return new Map(projectIds.map((id) => {
    const 痕 = 最近.get(id);
    return [id, `这个项目${退回叫法(痕 ? 按进公海记录定来由(痕.userId, 痕.reason, 我id) : false)}，按规矩回避：请别的管理分配`];
  }));
}
export const 回避分配话 = async (projectId: string, 我id: string): Promise<string> => (await 回避分配话们([projectId], 我id)).get(projectId)!;

/** 批量领取回执里回避的那几位各自那一句（T-1085）：按客户公海那一行是谁动的手说，上级代退、超时收的不说成他放的。一批一次查 */
export async function 领回避话们(customerIds: readonly string[], 我id: string): Promise<Record<string, string>> {
  const 行们 = await 看全部(() => 分段查([...customerIds], (段) => prisma.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, userId: true, reason: true } })));
  const 天 = await 读冷却天数();
  return Object.fromEntries(行们.map((行) => {
    const 来由 = 按进公海记录定来由(行.userId, 行.reason, 我id);
    return [行.customerId, `这家客户${来由 ? 退回叫法(来由) : "是你放回公海的"}，${天 === null ? "" : `${天} 天内`}领不回来`];
  }));
}

/** 领取回执里带的两样；没有放回过的不带 */
export const 领回避回执 = (话: Record<string, string>): { 回避?: string[]; 回避话?: Record<string, string> } => (Object.keys(话).length ? { 回避: Object.keys(话), 回避话: 话 } : {});
