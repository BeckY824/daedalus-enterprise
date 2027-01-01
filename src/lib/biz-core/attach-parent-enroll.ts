/**
 * 认附件父记录的开机登记口（T-1798）：判定留在 app/api/attachments/access.ts，加载即登记。没登记时按「认不出、不给看」回，打日志，绝不放行。
 */
import type { 归属 } from "@/lib/attachment-rules";

export type 认下 = { 叫法: string; 删依据?: string; 只本人传的?: string; 批次id?: string } | { 错: string; 状态: number };
export type 附件父列 = { opportunityId: string | null; leadId: string | null; contactId: string | null; projectId: string | null; followUpId?: string | null; userId?: string | null; createdAt?: Date; priceLogId?: string | null; contractChangeId?: string | null; settleId?: string | null; settleReceiptId?: string | null };
type 判法 = {
  认父记录: (挂在: 归属, 要改: boolean | "删") => Promise<认下>;
  认附件父记录: (a: 附件父列, 要改: boolean | "删") => Promise<认下>;
};
/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __attachParent?: 判法 };

/** 仅 api/attachments/access.ts 调；传 null = 摘掉（测试用） */
export function 登记认附件父记录(f: 判法 | null): void {
  g.__attachParent = f ?? undefined;
}

function 没接上(): 认下 {
  console.warn("[附件权限] 判定没接上，按认不出处理");
  return { 错: "找不到这个附件", 状态: 404 };
}

export const 认父记录: 判法["认父记录"] = async (挂在, 要改) => (g.__attachParent ? g.__attachParent.认父记录(挂在, 要改) : 没接上());
export const 认附件父记录: 判法["认附件父记录"] = async (a, 要改) => (g.__attachParent ? g.__attachParent.认附件父记录(a, 要改) : 没接上());
