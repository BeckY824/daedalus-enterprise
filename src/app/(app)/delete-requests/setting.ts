/** 删除框要的设定（T-1025），页面取数用：开关关着、没有删除资格 = null。删不删得了某一行仍由各页按 能删除 判 */
import { 删除走法 } from "@/lib/enterprise/permissions-delete";
import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import type { 组织 } from "@/lib/enterprise/org-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 删除设定 } from "@/components/DeleteAsk";
import { 申请删除 } from "./actions";

export async function 读删除设定(me: 谁, org: 组织 | null): Promise<删除设定 | null> {
  if (!删除申请开着()) return null;
  // 拿自己当负责人问走法：系统管理员 = 直接，其余能删的人 = 申请
  const 法 = 删除走法(me, org, me.id);
  if (法 === "不能") return null;
  return { 门槛: await 读原因门槛(), ...(法 === "申请" ? { 申请: 申请删除 } : {}) };
}
