"use server";

/** 首次跟进「没联系上」顺延次数上限（T-1372）。开关本身走 org-actions.ts 设规则 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { invalidateSettingsCache } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 认顺延次数原文, 是顺延次数, 顺延次数key, 最多顺延次数 } from "@/lib/enterprise/no-reach-core";

export async function 设顺延次数(次数: number, 基于: number): Promise<{ ok: boolean; error?: string }> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有总管理能改这个选项" };
  if (!是顺延次数(次数)) return { ok: false, error: `顺延次数填 1 到 ${最多顺延次数} 的整数` };
  const 前 = await 查完再写(async (tx) => {
    const 现 = 认顺延次数原文((await tx.setting.findUnique({ where: { key: 顺延次数key }, select: { value: true } }))?.value);
    if (现 !== 基于) return null;
    const value = JSON.stringify(次数);
    if (现 !== 次数) await tx.setting.upsert({ where: { key: 顺延次数key }, update: { value }, create: { key: 顺延次数key, value } });
    return 现;
  });
  invalidateSettingsCache();
  if (前 === null) return { ok: false, error: "刚被别人改过了，刷新看看再改" };
  if (前 !== 次数) {
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 顺延次数key,
      summary: `没联系上顺延次数上限从 ${前} 次改成 ${次数} 次`, detail: { 前, 后: 次数 },
    });
  }
  revalidatePath("/settings");
  return { ok: true };
}
