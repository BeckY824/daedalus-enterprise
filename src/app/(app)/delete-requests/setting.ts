/** 删除框要的设定（T-1025），页面取数用：开关关着、没有删除资格 = null。删不删得了某一行仍由各页按 能删除 判 */
import { 删除走法 } from "@/lib/enterprise/permissions-delete";
import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import type { 组织 } from "@/lib/enterprise/org-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 删除设定 } from "@/components/DeleteAsk";
import type { 在途删除 } from "@/components/DeletePendingLine";
import { 对象的删除申请, 在途删除申请号 } from "@/lib/enterprise/delete-request";
import type { 删除种类 } from "@/lib/enterprise/delete-request-core";
import { 申请删除, 撤回我的删除申请 } from "./actions";

export async function 读删除设定(me: 谁, org: 组织 | null): Promise<删除设定 | null> {
  if (!删除申请开着()) return null;
  // 拿自己当负责人问走法：系统管理员 = 直接，其余能删的人 = 申请
  const 法 = 删除走法(me, org, me.id);
  if (法 === "不能") return null;
  return { 门槛: await 读原因门槛(), ...(法 === "申请" ? { 申请: 申请删除 } : {}) };
}

/** 详情页头一次读齐：删除设定、在途申请那一行。本人和系统管理员看得到链接那行；别人只有 有入口（本来会摆「申请删除」）时给一行纯字。要走申请的人在途时不再出「申请删除」 */
export async function 读删除头(me: 谁 & { 视图由?: unknown }, org: 组织 | null, kind: 删除种类, id: string, 有入口 = false): Promise<{ 删除设定: 删除设定 | null; 在途删除?: 在途删除; 不出删除: boolean }> {
  const 删除设定 = await 读删除设定(me, org);
  const r = 删除申请开着() ? await 对象的删除申请(me, org, kind, id) : null;
  const 旁号 = !r && 有入口 && 删除设定?.申请 ? await 在途删除申请号(org, kind, id) : null;
  return {
    删除设定,
    在途删除: r ? { id: r.id, ...(r.能撤回 && !me.视图由 ? { 撤回: 撤回我的删除申请 } : {}) } : 旁号 ? { id: 旁号, 旁人: true } : undefined,
    不出删除: (!!r && !!删除设定?.申请) || !!旁号,
  };
}
