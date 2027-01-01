"use server";

import { revalidatePath } from "next/cache";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";
import { 知道停下了 } from "@/packs/finance/lib/board/stop-notice";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

/** 「先停下」点知道了（T-1506）：岗位账号也认，只标自己的 */
export async function 知道停下了动作(id: string): Promise<{ ok: boolean; error?: string }> {
  if (包没装("财务")) return { ok: false, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false, error: 停用话("财务") };
  const me = (await 岗位登录人()) ?? (await requireUser());
  if (me.视图由) return { ok: false, error: 视图只读话 };
  await 知道停下了(me.id, id);
  revalidatePath("/shipping");
  return { ok: true };
}
