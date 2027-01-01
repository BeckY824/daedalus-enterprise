/**
 * 平台结算批次和到账凭证的附件（T-1056）：传、看、删只给财务和系统管理员，别人拿直链也当没有。
 * 走现成的 /api/attachments（大小、个数同别的附件），这里只判身份。开关关着一律当没有。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 包库带原始 } from "@/lib/pack-db";
import { 删附件 } from "@/lib/biz-core/attachments";
import { getCurrentUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员 } from "@/lib/biz-core/permissions";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 作废批次话 } from "@/packs/finance/lib/board/platform-db";

const prisma = 包库带原始("财务");

type 结果 = { 叫法: string; 批次id: string } | { 错: string; 状态: number };
const 没有 = { 错: "找不到这个附件", 状态: 404 } as const;
export const 已确认凭证不能删话 = "先作废这笔到账再删";

/** 要改：true = 传（作废的批次、到账不再收），"删" = 删 */
export async function 认批次附件(挂在: { settleId: string } | { settleReceiptId: string }, 要改: boolean | "删"): Promise<结果> {
  if (!财务板块开着()) return 没有;
  const 我 = await getCurrentUser();
  if (!我) return { 错: "请先登录", 状态: 401 };
  const org = await 权限组织();
  if (!org || !(能办("财务", 我, org) || 是系统管理员(我, org))) return 没有;
  const 账 = "settleReceiptId" in 挂在
    ? await prisma.entPlatformReceipt.findUnique({ where: { id: 挂在.settleReceiptId }, select: { settleId: true, voidedAt: true, confirmedAt: true } })
    : null;
  const id = "settleId" in 挂在 ? 挂在.settleId : 账?.settleId;
  const 批 = id ? await prisma.entPlatformSettle.findUnique({ where: { id }, select: { id: true, platform: true, status: true } }) : null;
  if (!批) return 没有;
  if (要改 === true && 批.status === "已作废") return { 错: 作废批次话, 状态: 403 };
  if (要改 === true && 账?.voidedAt) return { 错: "这笔到账已经作废了", 状态: 403 };
  if (要改 === "删" && 账?.confirmedAt && !账.voidedAt) return { 错: 已确认凭证不能删话, 状态: 403 };
  return { 叫法: `平台结算批次「${批.platform}」${账 ? "的到账凭证" : ""}`, 批次id: 批.id };
}

/** 删到账凭证：复核和删行放一个事务里，判完权限以后刚被确认的也删不掉。返回 false = 没删 */
export async function 删到账凭证(附件id: string, 到账id: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const 账 = await tx.entPlatformReceipt.findUnique({ where: { id: 到账id }, select: { voidedAt: true, confirmedAt: true } });
    if (账?.confirmedAt && !账.voidedAt) return false;
    await 删附件(tx as PrismaClient, 附件id);
    return true;
  });
}
