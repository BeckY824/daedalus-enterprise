"use server";
/**
 * 设置 → 组织架构 → 功能开关里「新建客户、线索限销售和运营」的写入口（1212A-71，E-1251）。
 * 同 设公海按业务线：只有系统管理员（能改后台设置）；默认关；写 Setting + 操作日志（摘要「打开 / 关掉」打头）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { setSetting } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 新建限角色开着, 新建限角色开关key } from "@/lib/enterprise/create-roles-switch";

type 结果 = { ok: true } | { ok: false; error: string };

export async function 设新建限角色(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 新建限角色开着()) === on) return { ok: true };
    await setSetting(新建限角色开关key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 新建限角色开关key,
      summary: on ? "打开新建客户、线索限销售和运营" : "关掉新建客户、线索限销售和运营",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
