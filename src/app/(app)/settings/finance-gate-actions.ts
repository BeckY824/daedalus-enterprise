"use server";
/** 设置 →「财务板块」下「首款」「结清」：各自照旧拦 / 只提醒（T-1056）。和 设粘贴开关 一道门：只有系统管理员 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { invalidateSettingsCache } from "@/lib/settings";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import type { 财务步 } from "@/lib/project/finance-required";
import { 两道拦怎么拦, 两道拦键, 设两道拦, type 两道拦法 } from "@/lib/project/finance-board/settings";

export async function 设首款结清拦法(步: 财务步, v: 两道拦法): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (!能改后台设置(me, await 读组织())) return { ok: false, error: "只有系统管理员能改这项设置" };
    if (步 !== "首款到账" && 步 !== "交付结清") return { ok: false, error: "要改首款还是结清？" };
    if (v !== "提醒" && v !== "照旧拦") return { ok: false, error: "只能选照旧拦或只提醒" };
    if (!财务板块开着()) return { ok: false, error: "先打开「财务板块」" };
    invalidateSettingsCache();
    if ((await 两道拦怎么拦(步)) === v) return { ok: true };
    await 设两道拦(步, v);
    invalidateSettingsCache();
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 两道拦键[步], summary: `${步 === "首款到账" ? "首款没经财务确认时" : "结清时财务项没齐"}改成${v === "提醒" ? "只提醒、不拦" : "照旧拦"}` });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
