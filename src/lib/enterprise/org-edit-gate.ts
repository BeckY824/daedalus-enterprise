/** 设置里改组织、名单、飞书连接的同一道门和改完后的刷新（T-1798：从 settings/org-actions 拆出来，几份服务端动作共用） */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";

/** 组织、规则一改，谁看得到谁的客户就变了：页面和限定层的缓存一起清 */
export function 改完了() {
  忘掉企业版范围();
  revalidatePath("/settings");
}

/** 能改组织架构、业务角色、规则的人（11-01 只认业务角色）：总管理 director，勾了「不管设置」的不行；管理员 admin 只读。不能改返回 null */
export async function 能改的人() {
  if (!有规矩("权限")) return null;
  const me = await requireUser();
  return 能改后台设置(me, await 权限组织()) ? { me } : null;
}
export const 不能改 = { ok: false as const, error: "只有总管理能改组织架构" };
