"use server";
/**
 * 设置 → 功能开关里「按人停表」总开关的写入口（T-0701，北京 12-23 10:00 由系统管理员在界面打开）。
 * 同 设粘贴开关 一道门：只有系统管理员（能改后台设置）。写的是原来那个 设停表开关(开, 现在)：
 * 打开那一刻记「接管起点」、档位记录对齐，在途计时从此刻起按各人设置算、之前已走的分钟保留；关掉 = 计时回旧算法（停住的钟按旧算法从这一步起点重算），各人设置留着；再打开时接管起点按那一刻重新记。
 * 已经是这个值再拨 = 不动（不重写起点，免得开着期间的在途钟被重新当成「开启前」）、不记日志。
 * 两人先后拨：后写为准，各记一条（谁、何时、改前 → 改后）。时刻用 接收现在()（测试可注入）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 停表开着, 停表开关key, 设停表开关 } from "@/lib/enterprise/stop-clock-settings";
import { invalidateSettingsCache } from "@/lib/settings";

type 结果 = { ok: true } | { ok: false; error: string };

export async function 设停表总开关(on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    invalidateSettingsCache(); // 读库里最新的，不看进程缓存
    const 前 = await 停表开着();
    if (前 === on) return { ok: true };
    await 设停表开关(on, 接收现在());
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 停表开关key,
      summary: `${on ? "打开" : "关掉"}按人停表`,
      detail: { 前, 后: on },
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
