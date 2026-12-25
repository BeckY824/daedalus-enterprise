"use server";
/** 设置 →「开关总览」里的「认领评级」开关写入口（T-1176） */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { setSetting } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 公海评级开着, 公海评级开关key } from "@/lib/enterprise/pool-rating-db";

type 结果 = { ok: true } | { ok: false; error: string };

/** 认领评级开关（T-1176）：只有系统管理员能拨 */
export async function 设认领评级(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await 公海评级开着()) === on) return { ok: true };
    await setSetting(公海评级开关key, on);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 公海评级开关key,
      summary: on ? "打开认领评级" : "关掉认领评级",
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
