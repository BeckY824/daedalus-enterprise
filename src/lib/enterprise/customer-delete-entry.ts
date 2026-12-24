/**
 * 客户详情「更多操作 ▾」摆不摆「删除客户」（T-1040）：先只给系统管理员，而且照样要过「能删除」；切换视图（看别人视角）时不摆。
 * 只管摆不摆，能不能删仍由服务端 deleteCustomers 的 删除挡 判
 */
import { 能删除, 是系统管理员, type 谁 } from "./permissions";
import type { 组织 } from "./org-core";

export function 详情能删客户(me: 谁 & { 视图由?: unknown }, org: 组织 | null, 客户: { salesOwnerId: string | null; 在公海: boolean }): boolean {
  return !me.视图由 && 是系统管理员(me, org) && 能删除(me, org, 客户.在公海 ? null : 客户.salesOwnerId);
}
