"use server";

/**
 * 设置 → 团队成员编辑弹窗里「月上限点数」的写操作（二阶段 8.2）：给某位成员设 / 清每月点数上限。
 * 谁能改：和后台设置同一道门（企业版系统管理员、没勾「不管设置」；管理员只读）。
 * 存取、留痕（谁、旧值、新值）在 lib/enterprise/credit-cap.ts；判定在 lib/enterprise/credit-meter.ts（冻结前）。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 改月上限, 规整月上限 } from "@/lib/enterprise/credit-cap";

export async function 设成员月上限Action(成员id: string, 值: number | string | null): Promise<{ ok: true; 旧值: number | null; 新值: number | null; 变了: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  // 权限组织 在非企业版是 null：这个版本没有成员月上限，一并拒绝
  const org = await 权限组织();
  if (!org || !能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能设成员月上限" };
  if (typeof 成员id !== "string" || !成员id) return { ok: false, error: "没有这位成员" };
  const 新 = 规整月上限(值);
  if (新 === "非法") return { ok: false, error: "月上限要填正整数，留空表示不限" };
  const 人 = await prisma.user.findUnique({ where: { id: 成员id }, select: { id: true, name: true, active: true } });
  if (!人 || !人.active) return { ok: false, error: "没有这位在职成员" };
  const r = await 改月上限({ 操作人: { id: me.id, name: me.name }, 成员: { id: 人.id, name: 人.name }, 新值: 新 });
  if (r.变了) revalidatePath("/settings");
  return { ok: true, ...r };
}
