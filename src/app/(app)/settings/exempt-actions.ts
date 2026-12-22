"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import { 授权允许, 能力表 } from "@/lib/capability";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 认豁免次数原文, 是豁免次数, 豁免次数key, 最多豁免次数, 没这项话 } from "@/lib/enterprise/lead-giveup-core";

/**
 * 设每人每月豁免次数（T-0737）：和拨规则开关同一道门（只有总管理）。基于 = 改之前页面上的次数：
 * 库里已不是它（别人先改了）就拦、提示刷新。改了立即生效，按本月已用的条数比
 */
export async function 设豁免次数(次数: number, 基于: number): Promise<{ ok: boolean; error?: string }> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有总管理能改这个选项" };
  if (!授权允许(能力表.豁免)) return { ok: false, error: 没这项话 };
  if (!是豁免次数(次数)) return { ok: false, error: `每人每月次数填 1 到 ${最多豁免次数} 的整数` };
  const 前 = await 查完再写(async (tx) => {
    const 现 = 认豁免次数原文((await tx.setting.findUnique({ where: { key: 豁免次数key }, select: { value: true } }))?.value);
    if (现 !== 基于) return null;
    const value = JSON.stringify(次数);
    if (现 !== 次数) await tx.setting.upsert({ where: { key: 豁免次数key }, update: { value }, create: { key: 豁免次数key, value } });
    return 现;
  });
  invalidateSettingsCache();
  if (前 === null) return { ok: false, error: "刚被别人改过了，刷新看看再改" };
  if (前 !== 次数) {
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 豁免次数key,
      summary: `每人每月豁免次数从 ${前} 次改成 ${次数} 次`, detail: { 前, 后: 次数 },
    });
  }
  revalidatePath("/settings");
  return { ok: true };
}
