"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 不在了 } from "@/lib/not-there";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 免打扰key, 免打扰开关key, 旧免打扰key, 免打扰时段问题, 时段话, 规整免打扰, 设免打扰, type 免打扰时段 } from "@/lib/enterprise/quiet-hours";
import { 记下旧免打扰 } from "@/lib/enterprise/quiet-history";

/** Setting 原文 → 起止；没存、存坏了 = 默认 */
function 认时段原文(raw: string | undefined): 免打扰时段 {
  let v: unknown;
  try { v = raw === undefined ? undefined : JSON.parse(raw); } catch { /* 存坏了当没设 */ }
  const { 起, 止 } = 规整免打扰(v);
  return { 起, 止 };
}
/**
 * 改免打扰的起止时刻（T-0469，全公司一套；开关仍是 设规则「免打扰」）。基于 = 改之前页面上的值：别人先改过了，照样以这次为准，回一句提示说刚才被改成了什么。
 * 改了本进程立刻生效；别的进程 10 秒内从库里读到（刷新公司自定日）。截止时刻都是现算的：改之后才开始计时的按新时段，
 * 改之前就在计时的线索连换下来的那份一起避开（记下旧免打扰），不会比提醒里写明的更早收回
 */
export async function 设免打扰时段(时段: 免打扰时段, 基于: 免打扰时段): Promise<{ ok: true; 提示?: string } | { ok: false; error: string }> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有总管理能改免打扰时段" };
  const 错 = 免打扰时段问题(时段);
  if (错) return { ok: false, error: 错 };
  const 新 = { 起: 时段.起, 止: 时段.止 };
  try {
    const 前 = await 查完再写(async (tx) => {
      const 现 = 认时段原文((await tx.setting.findUnique({ where: { key: 免打扰key }, select: { value: true } }))?.value);
      const value = JSON.stringify(新);
      if (时段话(现) !== 时段话(新)) {
        await 记下旧免打扰(tx);
        await tx.setting.upsert({ where: { key: 免打扰key }, update: { value }, create: { key: 免打扰key, value } });
      }
      return 现;
    });
    invalidateSettingsCache();
    设免打扰(新, await getSetting<unknown>(免打扰开关key), await getSetting<unknown>(旧免打扰key));
    if (时段话(前) === 时段话(新)) return { ok: true };
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 免打扰key,
      summary: `免打扰时段从 ${时段话(前)} 改成 ${时段话(新)}`, detail: { 前, 后: 新 },
    });
    revalidatePath("/settings");
    const 看到的 = 认时段原文(JSON.stringify(基于));
    return 时段话(看到的) === 时段话(前) ? { ok: true } : { ok: true, 提示: `刚才别人已把免打扰改成 ${时段话(前)}，现在以你这次的 ${时段话(新)} 为准` };
  } catch (e) {
    return 不在了(e);
  }
}
