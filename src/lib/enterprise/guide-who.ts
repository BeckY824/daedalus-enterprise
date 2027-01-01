import { 能管设置of } from "@/lib/project-core/org-core";
import { 读组织 } from "@/lib/biz-core/org";
import { 只读业务角色 } from "@/lib/role-policy";
import type { 引导身份 } from "./guide-core";

/** 按业务角色算引导身份：只读 = 有只读角色且不兼总管理；能分配 / 看复盘 = 总管理、销售管理（复盘再加只读管理员） */
export async function 引导身份of(userId: string): Promise<引导身份> {
  const org = await 读组织();
  const 角色们 = org.成员.get(userId)?.角色们 ?? [];
  const 总 = 角色们.includes("director");
  const 销管 = 角色们.includes("sales_mgr");
  const 只读管理员 = 角色们.includes("admin");
  const 只读 = !总 && 角色们.length > 0 && 角色们.every((r) => 只读业务角色.includes(r));
  return { 只读: 只读 || 角色们.length === 0, 能分配: 总 || 销管, 看复盘: 总 || 销管 || 只读管理员, 系统管理员: 能管设置of(org, userId) };
}
