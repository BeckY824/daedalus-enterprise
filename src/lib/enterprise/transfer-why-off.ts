/**
 * T-1102：客户详情「转让」灰着时写的那句；null = 能转，或这个人本来就不该摆（只读角色、没业务角色、只看某人）。
 * 判定全用 permissions.ts 现成的（服务端 能转让客户 照拦），这里只挑话，不改谁能转
 */
import { 转让为什么不给, 能转出自己的, 只读角色, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

export function 转让置灰话(me: 谁, ownerId: string | null, org: 组织 | null): string | null {
  const 别人的 = 转让为什么不给(me, ownerId, org);
  if (别人的) return 别人的;
  return org && ownerId === me.id && !只读角色(me, org) && !能转出自己的(me, org) ? "你现在的业务角色不能转让客户，请找直属上级或系统管理员" : null;
}
