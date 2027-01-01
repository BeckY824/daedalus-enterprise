/** 项目页平台单卡（界面-06）的读法：包 读平台单，补取消、退货和能点哪几个按钮。看不看得到在 读平台单 里判；回 null 就不下发、不画 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 默认币种 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 改不了的话, 字段权限of } from "@/lib/enterprise/field-perm";
import type { SessionUser } from "@/lib/auth";
import { 默认异常类别id } from "@/lib/project/db";
import { 算进了 } from "@/packs/finance/lib/board/cancel-revert";
import { 读平台单 } from "@/packs/finance/lib/board/platform-read";

const prisma = 包库("财务");

export type 平台单卡数据 = {
  平台单: boolean;
  /** 这单负责人（或系统管理员） */
  本人: boolean;
  金额: { amount: number; currency: string } | null;
  默认币: string;
  /** 批次编号只给要按它动退货的人和财务、系统管理员 */
  批: { 结清: boolean; 批次id?: string } | null;
  退货: { amount: number; 已确认: boolean } | null;
  /** 财务核过的整单取消；留下 null = 没约定 */
  取消: { 留下: number | null } | null;
  能标: boolean; 能填: boolean; 能取消: boolean; 能填退货: boolean; 能确认退货: boolean; 能确认取消: boolean; 能改留下: boolean;
};

export async function 读平台单卡(me: SessionUser, projectId: string): Promise<平台单卡数据 | null> {
  const r = await 读平台单(me, projectId);
  if (!r || (!r.平台单 && !r.能标)) return null;
  const [org, p, f, it] = await Promise.all([
    读组织(),
    看全部(() => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: { ownerId: true, pooledAt: true, currency: true, result: true, exceptionCategoryId: true } })),
    看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelKeepAmount: true } })),
    看全部(() => prisma.entPlatformSettleItem.findFirst({ where: { projectId, settle: { status: { not: "已作废" } } }, select: { settleId: true, returnAmount: true, returnConfirmedAt: true } })),
  ]);
  if (!p) return null;
  const 财 = 能办("财务", me, org), 本人 = (!p.pooledAt && p.ownerId === me.id) || (!!org && 是系统管理员(me, org));
  const 基 = { 本人, 默认币: p.currency || 默认币种 };
  if (!r.平台单) {
    return { ...基, 平台单: false, 金额: null, 批: null, 退货: null, 取消: null, 能标: r.能标, 能填: false, 能取消: false, 能填退货: false, 能确认退货: false, 能确认取消: false, 能改留下: false };
  }
  const 已核 = f?.cancelStatus === "已核";
  // 没确认的归负责人填；财务确认过的只有财务（含系统管理员）能改
  const 能填退货 = !!it && (it.returnConfirmedAt ? 财 : 本人);
  const 类: readonly string[] = [默认异常类别id["纠纷取消"], 默认异常类别id["作废"]];
  return {
    ...基,
    平台单: true,
    金额: r.金额,
    批: r.批 && { 结清: r.批.结清, ...(it && (r.批.批次id || 能填退货) ? { 批次id: it.settleId } : {}) },
    退货: it?.returnAmount == null ? null : { amount: it.returnAmount, 已确认: !!it.returnConfirmedAt },
    取消: 已核 ? { 留下: f!.cancelKeepAmount } : null,
    能标: false,
    能填: r.能填 && !已核 && !改不了的话(await 字段权限of(me.id), ["商机金额"]),
    能取消: r.能取消,
    能填退货,
    能确认退货: 财 && it?.returnAmount != null && !it.returnConfirmedAt,
    能确认取消: 财 && !已核 && p.result === "异常状态" && 类.includes(p.exceptionCategoryId ?? ""),
    能改留下: 财 && 已核 && !(await 看全部(() => 算进了(prisma, projectId))),
  };
}
