import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { multiTenant } from "@/lib/tenant/context";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织, 直属上级of, 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置, 是总管理, 只读角色 } from "@/lib/enterprise/permissions";

// 设置动作共用的权限判断（从 actions.ts 搬出来）。不是 "use server" 文件：这几个不能变成可直接调的接口

/** 这个部署是不是托管版。托管版的「能不能登录」由控制面说了算，见 lib/tenant/members.ts */
export function 托管版(): boolean {
  return multiTenant();
}

/** 能改设置：企业版只认业务角色（QA #9，11-01）= 总管理 director，勾了「不管设置」的不行；管理员 admin 能进来看、不能改。别的版本照旧账号 ADMIN */
export async function 能改设置(me: { id: string; role: string }): Promise<boolean> {
  if (有规矩("权限")) return 能改后台设置(me, await 权限组织());
  return me.role === "ADMIN";
}

/** 设置页的所有写操作都要过这里 */
export async function requireAdmin() {
  const me = await requireUser();
  if (!(await 能改设置(me))) throw new Error("FORBIDDEN");
  return me;
}

/**
 * 谁能给这个人办离职（停用、停用前清点）：管理员；企业版 = 系统管理员 + 他明确填了的直属上级（D-36，11-03 B7-2）。
 * 上级不能停用总管理。不是企业版和原来一样，只认管理员。
 * 11-03 起直属上级这一条不再跟「按组织看客户」开关走：办离职只是停用，名下数据原地不动，不多给谁看什么
 */
export async function 能办离职(id: string) {
  if (!有规矩("权限")) return requireAdmin();
  const me = await requireUser();
  const org = await 权限组织();
  if (能改后台设置(me, org)) return requireAdmin();
  // 11-01 只认业务角色：上级不能停用总管理（原来看账号 ADMIN）；管理员 admin 只读，当了上级也不能办
  const 有人 = typeof id === "string" && id ? await prisma.user.count({ where: { id } }) : 0;
  if (有人 && org && !是总管理({ id, role: "" }, org) && !只读角色(me, org) && 直属上级of(await 读组织(), id) === me.id) return me;
  throw new Error("FORBIDDEN");
}
