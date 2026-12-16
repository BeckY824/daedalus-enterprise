"use server";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 读统计起算日 } from "@/lib/enterprise/stats-start";
import { 试算起算日, type 试算行 } from "@/lib/enterprise/stats-start-trial";

/** 设置页「试算」：只读，系统管理员（能改后台设置的人）可见；日期还没保存，只算不写 */
export async function 试算统计起算(日期: string): Promise<{ ok: true; 行: 试算行[] } | { ok: false; error: string }> {
  if (!企业版()) return { ok: false, error: "这是企业版的设置" };
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能试算" };
  const 行 = await 试算起算日(日期, await 读统计起算日());
  return 行 ? { ok: true, 行 } : { ok: false, error: "日期不对，请重新选" };
}
