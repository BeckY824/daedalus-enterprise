/** 项目列表行上 T-1760 加的几样：联系电话、批量退回 / 转让的可做标记（从 list.ts 拆出，只在服务端用） */
import { 分段查 } from "@/lib/sql-chunk";
import { defaultClient } from "@/lib/prisma";
import { 号码脱敏器按客户, 公海脱敏 } from "@/lib/enterprise/phone-mask";
import { 客户电话, 主联系人号码选 } from "@/lib/enterprise/primary-contact-phone";
import { 能放回公海, 能转让项目 } from "@/lib/enterprise/permissions";
import { 批量转让能用 } from "@/lib/enterprise/paid-assign";
import type { 项目行 } from "./board";

type 带号的行 = { id: string; customerId: string; pooledAt: Date | null; customer: { pool: unknown } };

/** 联系电话：打码同客户列表（字段权限、教练、市场下级建的；公海里的客户或项目打公海码）；客户看不到的、别线公海的不下发 */
export async function 项目行电话(rows: readonly 带号的行[], meId: string, 可见: { has(id: string): boolean }, 别线: { has(id: string): boolean }) {
  if (!rows.length) return () => null;
  const ids = [...new Set(rows.map((r) => r.customerId))];
  const [按, 客户们] = await Promise.all([
    号码脱敏器按客户(ids, meId),
    分段查(ids, (段) => defaultClient.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, phone: true, contacts: 主联系人号码选 } })),
  ]);
  const 客户表 = new Map(客户们.map((c) => [c.id, c]));
  return (p: 带号的行): string | null => {
    if (!可见.has(p.customerId) || 别线.has(p.customerId)) return null;
    const c = 客户表.get(p.customerId);
    return c ? 公海脱敏(按(c.id), !!(p.pooledAt || p.customer.pool))(客户电话(c) ?? "") || null : null;
  };
}

/** 批量退回公海、批量转让（付费 T-0813）这一行能不能做。只在企业版有组织时调 */
export function 行批量位(
  me: unknown,
  p: { pooledAt: Date | null; result: unknown; phase: string },
  组织: Parameters<typeof 能放回公海>[2],
  仅创建人看: boolean,
): Pick<项目行, "能退回" | "能批量转"> {
  if (p.pooledAt || p.result || 仅创建人看) return {};
  return {
    ...((p.phase === "线索" || p.phase === "商机") && 能放回公海(me as never, p as never, 组织) ? { 能退回: true as const } : {}),
    ...(批量转让能用() && 能转让项目(me as never, p as never, 组织) ? { 能批量转: true as const } : {}),
  };
}
