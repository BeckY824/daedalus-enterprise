/**
 * 推进必填里的「底价」（T-0610，Even E-1435「底价需要在方案环节就有」、E-1436 完成「方案敲定」时列进必填、E-1513 第 2 条本人填）。
 * 判定只放这一处：读必填数据（改节点、自动推、看板预检、项目页还差、试算都用它）调 读底价格；谁能填、找谁填的话调 底价谁填。
 * 这里回给页面的只有「填没填、谁能填」，不带底价的数：看不到底价的人不能从补填框看到。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/enterprise/org";
import { 能填底价, 事务里负责人的口径 } from "./commission-db";
import { 结算开着 } from "./settle-switch";
import { 订单底价由财务话 } from "./settle-words";
import { 节点必填 } from "./required";
import type { 组织规则 } from "./org-rules";
import { 有效线索节点 } from "./stage-gates";

type 谁 = { id: string; role?: string | null; name?: string };
type 项目 = { ownerId: string; pooledAt?: Date | null; phase: string };

/** 这个节点（或算有效沟通要看的线索验证节点）配没配底价；没配一句库都不多查 */
export const 要读底价 = (规则: 组织规则 | undefined, node: string): boolean => !!规则 && [node, 有效线索节点].some((n) => 节点必填(规则, n).includes("底价"));

/**
 * 底价填没填、这个项目要不要底价。
 *   - 填 0 算填了（商机阶段本来就能存 0），空 = 没填，两样分开；提成已经固定的不再要（那时底价改不了）
 *   - 不要底价：提成已线下结清（不在系统计提）、负责人此刻按结算金额提成（「每人选结算口径」没开 = 都按底价）
 */
export async function 读底价格(tx: Prisma.TransactionClient, projectId: string): Promise<{ 填了: boolean; 不要: boolean }> {
  // 只判填没填、不回给页面：绕开可见范围读（同 读必填数据 读客户）
  const p = await 看全部(() => tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, commissionOfflineSettledAt: true, entCommission: { select: { basePrice: true, fixedAt: true } } } }));
  if (!p) return { 填了: false, 不要: false };
  const 填了 = p.entCommission?.basePrice != null || !!p.entCommission?.fixedAt;
  return { 填了, 不要: !填了 && (!!p.commissionOfflineSettledAt || (await 事务里负责人的口径(tx, p.ownerId)).口径 === "结算金额") };
}

/** 差底价时：这个人能不能当场填，下一步该怎么办（补填框、被拦的那句话共用）。权限和 存项目底价 同一个判断 */
export function 底价谁填(me: 谁, p: 项目, org: 组织 | null, 负责人名: string | null | undefined): { 能填: boolean; 话: string } {
  if (结算开着() && p.phase === "订单") return { 能填: false, 话: 订单底价由财务话 };
  if (能填底价({ id: me.id, role: me.role ?? "" }, p, org)) return { 能填: true, 话: "在「完成节点」的框里直接填，或在「提成」卡的项目底价里填" };
  return { 能填: false, 话: `底价由项目负责人${负责人名 ? `「${负责人名}」` : ""}填，请先找 TA 填好` };
}

/** 改节点 被「还差底价」拦下时接在后面的那句（看板、完成节点、首页 AI 都回这句） */
export async function 底价没填话(tx: Pick<Prisma.TransactionClient, "user">, me: 谁, p: 项目, org: 组织 | null): Promise<string> {
  const 负责人 = p.ownerId ? await tx.user.findUnique({ where: { id: p.ownerId }, select: { name: true } }) : null;
  return 底价谁填(me, p, org, 负责人?.name).话;
}
