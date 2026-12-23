/**
 * 沟通录音的声音留几天（T-0519 单 2）：设置值，默认 7，从保存成沟通那刻（endedAt）算；到期只删声音，文字、纪要留着。
 * 改了只影响还没删的（清理一轮 每次现读）。录音点评仍是 coach-rec.ts 音频保留天。
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { 权限组织 } from "./org";
import { 能改后台设置 } from "./permissions";
import { 企业版 } from "./switch";
import { 正在切换视图 } from "./view-as";

export const 沟通音频保留天键 = "enterprise.followRec.keepDays";
export const 默认沟通音频保留天 = 7;
export const 最长沟通音频保留天 = 180;
const 天数对 = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 最长沟通音频保留天;

export async function 读沟通音频保留天(): Promise<number> {
  const v = await getSetting<unknown>(沟通音频保留天键);
  return 天数对(v) ? v : 默认沟通音频保留天;
}

/** 系统管理员改天数（切换视图时不能改） */
export async function 设沟通音频保留天(me: Actor & { role: string }, 天: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  if (!能改后台设置(me, await 权限组织()) || (await 正在切换视图())) return { ok: false, error: "只有系统管理员能改（切换视图时不能改）" };
  if (!天数对(天)) return { ok: false, error: `天数要是 1 到 ${最长沟通音频保留天} 的整数` };
  if (天 !== (await 读沟通音频保留天())) {
    await setSetting(沟通音频保留天键, 天);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 沟通音频保留天键, summary: `沟通录音的声音改成保存后留 ${天} 天` });
  }
  return { ok: true };
}
