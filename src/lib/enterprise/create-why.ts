import type { 组织 } from "@/lib/project-core/org-core";
import { 只看的人, 只看某人话, 只看某人要改话, 只读角色, 只读话of, 没设业务角色, 能新建, 没业务角色不能新建话, 角色不能新建话 } from "@/lib/biz-core/permissions";

/** 新建按钮灰着写的那句：只有设了「只看某人」的给（T-0929）；别的不能新建的人照旧不摆 = undefined */
export const 只看新建挡话 = (org: 组织 | null, id: string): string | undefined => (只看的人(org, id) && !没设业务角色(org, id) && !只读角色({ id }, org) ? 只看某人要改话 : undefined);

/** 联系人页「添加联系人」、未归属联系人的改 / 挂 / 删 / 撤销，界面和服务端同一处判断：设了「只看某人」回那句，没设 null（T-0957） */
export const 只看写挡话 = (org: 组织 | null, id: string): string | null => (只看的人(org, id) ? 只看某人话 : null);

/** ?new=1 进来办不了时说的那句 = 服务端拒绝新建的原话；能新建 = null（T-1571） */
export function 新建拦话(me: { id: string; role: string }, org: 组织 | null): string | null {
  if (能新建(me, org)) return null;
  if (只读角色(me, org)) return 只读话of(me, org);
  if (只看的人(org, me.id)) return 只看某人要改话;
  return 没设业务角色(org, me.id) ? 没业务角色不能新建话 : 角色不能新建话;
}
