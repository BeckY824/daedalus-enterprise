"use server";

/**
 * 设置 →「打法审核人」的动作：先判包装没装、打法开关、系统管理员、是否在切换视图，读写在 packs/coach/lib/playbook-reviewers.ts。
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { requireUser } from "@/lib/auth";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 打法开着, 能写行业打法 } from "@/packs/coach/lib/playbook-gate";
import { 读审核人, 存审核人, type 审核人设置 } from "@/packs/coach/lib/playbook-reviewers";

const 没开话 = "这个版本没有开通打法";

/** 设置页卡用：没开通、不是系统管理员回 null（卡不出现） */
export async function 读打法审核人(): Promise<审核人设置 | null> {
  if (包没装("教练")) return null;
  const me = await requireUser();
  if (!打法开着() || !(await 能写行业打法(me))) return null;
  return 读审核人();
}

export async function 存打法审核人(名单: string[], 原: string[]): Promise<{ ok: true; 名单: string[] } | { ok: false; error: string }> {
  if (包没装("教练")) return { ok: false as const, error: 没开话 };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  const me = await requireUser();
  if (!打法开着()) return { ok: false, error: 没开话 };
  if (await 正在切换视图()) return { ok: false, error: "正在切换视图，只能看不能改" };
  if (!(await 能写行业打法(me))) return { ok: false, error: "只有系统管理员能改" };
  return 存审核人(me, 名单, 原);
}
