/**
 * 删除类判定（从 permissions.ts 拆出，3.2；permissions.ts 原样 re-export，调用点不改）：软删、列表删除按钮、真删、回收站。
 * 依赖 permissions.ts 的小工具，互相 import 只在调用时用，没有顶层求值，循环没事。
 */
import { 是系统管理员, 只读角色, 只看的人, 有, 老, 老板, 查表, 负责人角色, type 谁 } from "@/lib/biz-core/permissions";
import { 策略表开关 } from "@/lib/biz-core/policy-table";
import { 新功能开着 } from "@/lib/new-feature-gate";
import { 能力表 } from "@/lib/capability-data";
import type { 组织 } from "@/lib/project-core/org-core";

/**
 * 软删（客户、联系人、项目、线索、沟通记录进回收站）：系统管理员；销售、销管、渠运删自己负责的（V3.5.1）。
 * 条线总管理、市管、项目组员、管理员只读、只看某人的不能删。负责人 = 这一行的负责人（客户 salesOwnerId、项目 ownerId）；
 * 跟进、附件这类挂在项目 / 客户下的，传它所属那一行的负责人。
 * 一人多个角色按任一角色放行（P-判定-01，客户 11-18 第 11 题选 A）：条线总管理兼销管 / 销售 / 渠运的，自己负责的能删，
 * 别人负责的照旧不能删；条线身份不再一票否决
 */
export function 能删除(me: 谁, org: 组织 | null, 负责人: string | null | undefined): boolean {
  if (老()) return 老板(me);
  if (!org || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  if (是系统管理员(me, org)) return true;
  return !!负责人 && 负责人 === me.id && 有(org, me.id, 负责人角色);
}

/**
 * 删客户、删项目走哪条路（T-1025）：直接 / 申请 / 不能。只给这两件事用，合并、换客户、删沟通、删附件、删联系人照旧问 能删除。
 * 开关 delete-request 关着 = 能删的都直接删；开着 = 只有系统管理员直接删，其余能删的人提交申请。只在服务端算（客户端里 新功能开着 恒为假）
 */
export type 删除走法结果 = "直接" | "申请" | "不能";
export function 删除走法(me: 谁, org: 组织 | null, 负责人: string | null | undefined): 删除走法结果 {
  if (!能删除(me, org, 负责人)) return "不能";
  return 老() || 是系统管理员(me, org) || !新功能开着(能力表.删除申请) ? "直接" : "申请";
}

/** 还能不能当删除申请的申请人：在职、仍是销售 / 销管 / 渠运、没变成只读或只看某人 */
export function 能当删除申请人(org: 组织, id: string): boolean {
  return !只读角色({ id }, org) && !只看的人(org, id) && 有(org, id, 负责人角色);
}

/** 列表上摆不摆删除按钮（批量删）：有可能删得了任何一行的人。每行删不删得了，服务端再按 能删除 逐行判 */
export function 能删一些(me: 谁, org: 组织 | null): boolean {
  if (老()) return 老板(me);
  if (org && 新功能开着(策略表开关)) return 查表("删一些", me, org);
  if (!org || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  return 是系统管理员(me, org) || 有(org, me.id, 负责人角色);
}

/** 真删（回收站里彻底删除、清空回收站）：只有系统管理员 */
export function 能真删(me: 谁, org: 组织 | null): boolean {
  if (org && !老() && 新功能开着(策略表开关)) return 查表("真删", me, org);
  return 是系统管理员(me, org);
}

/** 回收站：看、恢复，公海里恢复无效客户：系统管理员 + 回收站副手（V3.5.1） */
export function 能恢复(me: 谁, org: 组织 | null): boolean {
  if (是系统管理员(me, org)) return true;
  return !老() && !!org?.成员.has(me.id) && !!org.回收站副手?.has(me.id);
}

