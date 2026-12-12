/**
 * 能力打分：谁能给谁打（纯函数，不碰库）。范围完全复用主管工作台（coach-desk 的 能看教练台 / 我带的人），不另写一套。
 *   - 上级评：能看教练台、不是只读角色（销售教练、管理员 admin 只读，不能打）、被评人在「我带的人」里、且不是只经虚线带的（虚线只读）；不能给自己打上级分
 *   - 自评：只能给自己打，且自己是能被打分的人（能当负责人的销售类成员）
 *   - 停用的人不在组织里（org.成员 只收在职）：不能被打，也不能打
 * 开关（整块功能 / 上级评 / 自评）与「切换视图只读」由调用方先判，这里只管人和人的关系。
 */
import type { 组织 } from "./org-core";
import { 能看教练台, 我带的人 } from "./coach-desk";
import { 教练看全部, 能当负责人, 是销售角色, 只读角色 } from "./permissions";
import type { 打分方, 参与方 } from "./skill-score-rules";

type 谁 = { id: string; role?: string | null };

export function 能给他打(me: 谁, org: 组织 | null, 被评人: string, 方: 打分方, 参: 参与方): { ok: true } | { ok: false; error: string } {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (!org || !org.成员.has(me.id)) return 拒("没有权限打分");
  if (!org.成员.has(被评人)) return 拒("这个人不在你的打分范围内（已停用或不存在）");
  if (方 === "自评") {
    if (!参.自评) return 拒("自评没有打开");
    if (被评人 !== me.id) return 拒("自评只能给自己打");
    if (!能当负责人(org, me.id) || !是销售角色(org, me.id)) return 拒("你不在打分范围内");
    return { ok: true };
  }
  if (!参.上级评) return 拒("上级评没有打开");
  if (被评人 === me.id) return 拒("不能给自己打上级分");
  if (只读角色(me, org) || 教练看全部(me, org)) return 拒("只读角色不能打分");
  if (!能看教练台(me, org)) return 拒("没有权限打分");
  const 带 = 我带的人(me, org).find((x) => x.id === 被评人);
  if (!带) return 拒("这个人不在你的打分范围内");
  if (带.来源 === "虚线") return 拒("虚线下属只能看，不能打分");
  return { ok: true };
}
