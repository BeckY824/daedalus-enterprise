"use server";
/** 设置 →「财务板块」下「首款」「结清」各自照旧拦 / 只提醒、低价办法、两个提醒天数（T-1056）。和 设粘贴开关 一道门：只有系统管理员 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { 到期提前天数键, 催验收天数键, 设提醒天数 } from "@/packs/finance/lib/board/due-remind";
import { 不在了 } from "@/lib/not-there";
import { 读组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { invalidateSettingsCache } from "@/lib/settings";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import type { 财务步 } from "@/packs/finance/lib/finance-required";
import { 两道拦怎么拦, 两道拦键, 设两道拦, 读低价办法, 设低价办法, 低价办法键, type 两道拦法 } from "@/packs/finance/lib/board/settings";
import type { 低价办法 } from "@/packs/finance/lib/board/price-rules";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 设首款结清拦法(步: 财务步, v: 两道拦法): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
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

/** 低于参考底价能不能继续（两选一）：只有系统管理员能改 */
export async function 设低价办法动作(v: 低价办法): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const me = await requireUser();
  try {
    if (!能改后台设置(me, await 读组织())) return { ok: false, error: "只有系统管理员能改这项设置" };
    if (v !== "附同意可继续" && v !== "一律不能低于") return { ok: false, error: "只能选附同意可继续或一律不能低于" };
    if (!财务板块开着()) return { ok: false, error: "先打开「财务板块」" };
    invalidateSettingsCache();
    if ((await 读低价办法()) === v) return { ok: true };
    await 设低价办法(v);
    invalidateSettingsCache();
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 低价办法键, summary: `低于参考底价改成${v}` });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 到期提前几天提醒、发货后几天催验收日期：只有系统管理员能改，1–90 的整数 */
export async function 设提醒天数Action(项: "到期" | "验收", n: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const me = await requireUser();
  try {
    if (!能改后台设置(me, await 读组织())) return { ok: false, error: "只有系统管理员能改这项设置" };
    if (项 !== "到期" && 项 !== "验收") return { ok: false, error: "要改哪一项提醒？" };
    if (!Number.isInteger(n) || n < 1 || n > 90) return { ok: false, error: "请填 1 到 90 的整数" };
    if (!财务板块开着()) return { ok: false, error: "先打开「财务板块」" };
    const 键 = 项 === "到期" ? 到期提前天数键 : 催验收天数键;
    invalidateSettingsCache();
    if ((await getSetting<unknown>(键)) === n) return { ok: true };
    await 设提醒天数(键, n);
    invalidateSettingsCache();
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 键, summary: `${项 === "到期" ? "到期提前提醒" : "发货后催验收日期"}改成 ${n} 天` });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
