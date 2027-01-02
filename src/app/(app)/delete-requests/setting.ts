/** 删除框要的设定（T-1025），页面取数用：开关关着、没有删除资格 = null。删不删得了某一行仍由各页按 能删除 判 */
import { 删除走法 } from "@/lib/biz-core/permissions-delete";
import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/biz-core/permissions";
import type { 删除设定 } from "@/components/DeleteAsk";
import type { 在途删除 } from "@/components/DeletePendingLine";
import { 对象的删除申请, 客户在途挡项目, 最后项目挡话, 在途删除客户们, 申请话 } from "@/lib/flows/delete-request";
import type { 删除种类 } from "@/lib/enterprise/delete-request-core";
import { 申请删除, 撤回我的删除申请 } from "@/actions/delete-request-actions";

export async function 读删除设定(me: 谁, org: 组织 | null): Promise<删除设定 | null> {
  if (!删除申请开着()) return null;
  // 拿自己当负责人问走法：系统管理员 = 直接，其余能删的人 = 申请
  const 法 = 删除走法(me, org, me.id);
  if (法 === "不能") return null;
  return { 门槛: await 读原因门槛(), 冷却天数: await 读冷却天数(), ...(法 === "申请" ? { 申请: 申请删除 } : {}) };
}

/** 详情页头一次读齐：删除设定、在途申请那一行，只给本人和系统管理员。要走申请的人自己的申请在途时不再出「申请删除」；换了负责人后旧申请不挡新负责人（点申请时作废） */
export async function 读删除头(me: 谁 & { 视图由?: unknown }, org: 组织 | null, kind: 删除种类, id: string): Promise<{ 删除设定: 删除设定 | null; 在途删除?: 在途删除; 不出删除: boolean }> {
  let 删除设定 = await 读删除设定(me, org);
  if (kind === "project" && org && 删除设定?.申请 && (await 客户在途挡项目(org, id))) 删除设定 = { ...删除设定, 挡: 申请话.客户在途 };
  if (kind === "project" && 删除设定 && !删除设定.挡) {
    const 挡 = await 最后项目挡话(me, id, !!删除设定.申请);
    if (挡) 删除设定 = { ...删除设定, 挡 };
  }
  const r = 删除申请开着() ? await 对象的删除申请(me, org, kind, id) : null;
  return {
    删除设定,
    在途删除: r ? { id: r.id, ...(r.能撤回 && !me.视图由 ? { 撤回: 撤回我的删除申请 } : {}) } : undefined,
    不出删除: !!r && !!删除设定?.申请,
  };
}

/** 客户列表这一页的行带上在途删除标（T-1087）；开关关着、这一页没有 = 原样返回 */
export async function 带删除标<T extends { id: string }>(me: 谁, org: 组织 | null, 行们: T[]): Promise<(T & { 待删?: boolean })[]> {
  const 有 = await 在途删除客户们(me, org, 行们.map((r) => r.id));
  return 有.size ? 行们.map((r) => (有.has(r.id) ? { ...r, 待删: true } : r)) : 行们;
}
