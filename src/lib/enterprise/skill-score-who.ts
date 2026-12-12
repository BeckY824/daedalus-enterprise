/**
 * 能力打分：谁能给谁打（纯函数，不碰库）。范围完全复用主管工作台（coach-desk 的 能看教练台 / 我带的人），不另写一套。
 *   - 上级评（E-1269 先按 A，12-13）：只有**直属**实线上级能打，外加条线总管理（被评人的线 = 本线）、系统管理员（全公司）代打；隔级实线上级、虚线上级能看不能打。
 *     只拒只读角色（纯销售教练、管理员 admin）；兼教练的销售管理按并集照常打（教练看全部不再拒），但也只放直属；不能给自己打上级分
 *   - 自评：只能给自己打，且自己是能被打分的人（能当负责人的销售类成员）
 *   - 停用的人不在组织里（org.成员 只收在职）：不能被打，也不能打
 * 开关（整块功能 / 上级评 / 自评）与「切换视图只读」由调用方先判，这里只管人和人的关系。
 */
import type { 组织 } from "./org-core";
import { 能看教练台, 我带的人 } from "./coach-desk";
import { 条线范围of, 条线的线 } from "./line-viewer";
import { 能当负责人, 是销售角色, 是系统管理员, 只读角色 } from "./permissions";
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
  if (只读角色(me, org)) return 拒("只读角色不能打分");
  if (!能看教练台(me, org)) return 拒("没有权限打分");
  const 带 = 我带的人(me, org).find((x) => x.id === 被评人);
  if (!带) return 拒("这个人不在你的打分范围内");
  if (带.来源 === "直属") return { ok: true };
  // 代打：先认身份再看关系（系统管理员 / 条线总管理兼某人的虚线上级时，来源标的是「虚线」，不能因此拒）
  if (是系统管理员(me, org)) return { ok: true };
  // 条线总管理代打：被评人自己的线必须等于本线。条线范围of 里还含别线的实线 / 虚线下属（给「看」用），那些只能看不能打
  const 线 = 条线的线(org, me.id);
  if (线 && org.成员.get(被评人)?.line === 线 && 条线范围of(org, me.id)?.人们.includes(被评人)) return { ok: true };
  return 拒(带.来源 === "虚线" ? "虚线下属只能看，不能打分" : "只有直属上级（或本线总管理、系统管理员）能打分，隔级只能看");
}
