"use server";

import { requireUser } from "@/lib/auth";
import { 读组织 } from "@/lib/enterprise/org";
import { 能填结算 } from "@/lib/enterprise/permissions";
import { 导入后没固定, type 没固定名单 } from "@/packs/finance/lib/import-unfixed";
import { 包没装 } from "@/lib/packs-off";

/** 导入改过、结算已确认、提成还没固定的单（T-0826）。只给系统管理员和财务名单里的人；列哪些单再按看提成收 */
export async function 导入没固定名单(): Promise<{ ok: true; 单: 没固定名单 | null } | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  const me = await requireUser();
  if (!能填结算(me, await 读组织())) return { ok: false, error: "只有系统管理员和财务名单里的人能看" };
  return { ok: true, 单: await 导入后没固定(me) };
}
