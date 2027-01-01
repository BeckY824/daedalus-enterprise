/**
 * 能力打分：谁能给谁打（纯函数，不碰库）。
 *   - 谁被打分（E-1273，12-13）：角色里含「销售」（sales）这一项的人才被打、才自评；只任销售管理 / 市场管理的不被打、不自评（他们照样给直属的销售打）；兼着 sales_mgr + sales 的要被打。
 *     只在这里判，不动 permissions.ts 的 是销售角色 和 coach-desk 的 我带的人（别处在用）。角色后来去掉销售的：已打的分留着、旧月照看，这里不再放行 = 不能再打
 *   - 上级评（E-1269 回改，12-13）：只有**实线直属上级**能打（总管理本人就是直属上级的照常能打）；条线总管理 / 系统管理员不再代打，隔级、虚线上级都能看不能打。
 *     只拒只读角色（纯销售教练、管理员 admin）；不能给自己打上级分
 *   - 自评：只能给自己打，且自己是被打分的人
 *   - 停用的人不在组织里（org.成员 只收在职）：不能被打，也不能打
 * 开关（整块功能 / 上级评 / 自评）与「切换视图只读」由调用方先判，这里只管人和人的关系。
 */
import type { 组织 } from "@/lib/project-core/org-core";
import { 能看教练台 } from "@/packs/coach/lib/coach-desk";
import { 直属上级of } from "@/lib/project-core/org-core";
import { 能当负责人, 只读角色, 有业务角色 } from "@/lib/enterprise/permissions";
import type { 打分方, 参与方 } from "@/packs/coach/lib/skill-score-rules";

type 谁 = { id: string; role?: string | null };

/** 这个人要不要被打分：在职、能当负责人、角色里含「销售」（sales）。只任销售管理的不算 */
export function 能被打分(org: 组织 | null, id: string): boolean {
  return !!org && org.成员.has(id) && 能当负责人(org, id) && 有业务角色({ id }, org, "sales");
}

/** 直属上级里有没有人能给他打：有直属上级、在职、不是只读角色、有资格看教练台。矩阵那一格没有 = 标「直属上级不能打分」 */
export function 有能打的直属上级(org: 组织 | null, 被评人: string): boolean {
  if (!org) return false;
  const 上 = 直属上级of(org, 被评人);
  return !!上 && org.成员.has(上) && !只读角色({ id: 上 }, org) && 能看教练台({ id: 上 }, org);
}

export const 只有直属话 = "只有直属上级能打分";

export function 能给他打(me: 谁, org: 组织 | null, 被评人: string, 方: 打分方, 参: 参与方): { ok: true } | { ok: false; error: string } {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (!org || !org.成员.has(me.id)) return 拒("没有权限打分");
  if (!org.成员.has(被评人)) return 拒("这个人不在你的打分范围内（已停用或不存在）");
  if (!能被打分(org, 被评人)) return 拒("这个人现在不是销售，不用打分（以前打的分照常留着）");
  if (方 === "自评") {
    if (!参.自评) return 拒("自评没有打开");
    if (被评人 !== me.id) return 拒("自评只能给自己打");
    return { ok: true };
  }
  if (!参.上级评) return 拒("上级评没有打开");
  if (被评人 === me.id) return 拒("不能给自己打上级分");
  if (只读角色(me, org)) return 拒("只读角色不能打分");
  if (!能看教练台(me, org)) return 拒(只有直属话);
  if (直属上级of(org, 被评人) === me.id) return { ok: true };
  return 拒(只有直属话);
}
