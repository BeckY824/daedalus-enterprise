/**
 * T-1102：客户详情「转让」灰着时写的那句；null = 能转，或这个人本来就不该摆（只读角色、没业务角色、只看某人）。
 * 判定全用 permissions.ts 现成的（服务端 能转让客户 照拦），这里只挑话，不改谁能转
 */
import { 转让为什么不给, 能转出自己的, 只读角色, type 谁 } from "@/lib/enterprise/permissions";
import { 离职直属上级, type 组织 } from "@/lib/project-core/org-core";

export function 转让置灰话(me: 谁, ownerId: string | null, org: 组织 | null): string | null {
  const 别人的 = 别人的转让话(me, ownerId, org);
  if (别人的) return 别人的;
  return org && ownerId === me.id && !只读角色(me, org) && !能转出自己的(me, org) ? "你现在的业务角色不能转让客户，请找直属上级或系统管理员" : null;
}

/** 负责人是别人、我转不了时写的那句；客户页和项目页同一句（T-1413：项目页原来漏了停用负责人这一支） */
export function 别人的转让话(me: 谁, ownerId: string | null, org: 组织 | null): string | null {
  const 别人的 = 转让为什么不给(me, ownerId, org);
  // T-1376：停用同事名下的不给直接转（P-转-14 走离职交接），直属上级别看到「直属上级能转」那句
  if (别人的 && org && ownerId && org.停用的?.has(ownerId)) {
    const 上 = 离职直属上级(org, ownerId);
    if (!上) return "负责人已停用且没有在职的直属上级，只有系统管理员能办";
    if (上 === me.id) return "这位负责人已停用，请回客户列表，点页头「离职交接」办理";
  }
  return 别人的;
}
