/**
 * 客户详情「更多操作 ▾」摆不摆删除（T-1040）：切换视图（看别人视角）时不摆。删除申请开关关着只给系统管理员（照样要过「能删除」）；
 * 开着按 删除走法，能直接删或能申请的都摆（T-1025）。只管摆不摆，能不能删仍由服务端 deleteCustomers 的 删除挡 判
 */
import { 是系统管理员, type 谁 } from "@/lib/biz-core/permissions";
import { 删除走法 } from "@/lib/biz-core/permissions-delete";
import { 删除申请开着 } from "./delete-request-core";
import type { 组织 } from "@/lib/project-core/org-core";

export function 详情能删客户(me: 谁 & { 视图由?: unknown }, org: 组织 | null, 客户: { salesOwnerId: string | null; 在公海: boolean }): boolean {
  if (me.视图由 || 删除走法(me, org, 客户.在公海 ? null : 客户.salesOwnerId) === "不能") return false;
  return 删除申请开着() || 是系统管理员(me, org);
}
