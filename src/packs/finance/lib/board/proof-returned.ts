/**
 * 付款凭证被财务退回（T-1456）：到期提醒（due-remind.ts）和「到账等确认」（waiting.ts）共用的判断和找人。
 *   - 退回没补 = 回款没确认、有被退回过的凭证、一张有效凭证（没退回；删掉的行本来就不在）都没有
 *   - 补传 = 现有的有效凭证都是退回之后才传的
 *   - 退回一张时手里还有别的有效凭证、从没退回、从没传过：都不在返回里，照原来算
 */
import { 读附件 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 是系统管理员of, 直属上级of, 离职直属上级, 负责人和上级, type 组织 } from "@/lib/project-core/org-core";
import { 凭证开着 } from "@/lib/project-core/proof-switch";

const prisma = 包库("财务");

export type 凭证状况 = { 种: "退回" | "补传"; /** 退回 = 最后一次退回那一刻；补传 = 补上那一刻 */ 起: Date };

export async function 退回过的回款(回款: readonly { id: string; confirmedAt: Date | null }[]): Promise<Map<string, 凭证状况>> {
  const 出 = new Map<string, 凭证状况>();
  // 「财务确认」关着没人能退回、确认，一律照原来算
  const ids = 凭证开着() ? 回款.filter((r) => !r.confirmedAt).map((r) => r.id) : [];
  if (!ids.length) return 出;
  const 证 = await 分段查(ids, (段) => 读附件("财务").attachment.findMany({ where: { paymentId: { in: 段 } }, select: { paymentId: true, createdAt: true, returnedAt: true } }));
  for (const id of new Set(证.filter((a) => a.returnedAt).map((a) => a.paymentId!))) {
    const 本 = 证.filter((a) => a.paymentId === id);
    const 退 = 本.flatMap((a) => (a.returnedAt ? [a.returnedAt.getTime()] : []));
    const 有效 = 本.filter((a) => !a.returnedAt).map((a) => a.createdAt.getTime());
    if (!有效.length) 出.set(id, { 种: "退回", 起: new Date(Math.max(...退)) });
    else if (退.some((t) => t <= Math.min(...有效))) 出.set(id, { 种: "补传", 起: new Date(Math.min(...有效)) });
  }
  return 出;
}

const 在职管理员 = (org: 组织): string[] => [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
/** 跟着当前负责人走；负责人停用还没换人 = 直属上级和系统管理员 */
export const 跟单人们 = (org: 组织, ownerId: string): string[] =>
  org.成员.has(ownerId) ? [ownerId] : [...new Set([...负责人和上级(org, ownerId), ...在职管理员(org)])];
/** 负责人的直属上级（停用的看停用前填的，在职才算）；没有就系统管理员 */
export const 上级或管理员 = (org: 组织, ownerId: string): string[] => {
  const 上 = 直属上级of(org, ownerId) ?? 离职直属上级(org, ownerId);
  return 上 && org.成员.has(上) ? [上] : 在职管理员(org);
};
