/**
 * 沟通录音的声音留几天（T-0519 单 2）：设置值，默认 7，从保存成沟通那刻（endedAt）算；到期只删声音，文字、纪要留着。
 * 改了只影响还没删的（清理一轮 每次现读）；调小会删到已存的，要带着段数确认才存。录音点评仍是 rec.ts 音频保留天。
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { setSetting, 设置原值们 } from "@/lib/settings";
import { defaultClient } from "@/lib/prisma";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 能力 } from "@/lib/capability";
import { 正在切换视图 } from "@/lib/biz-core/view-as";

export const 沟通音频保留天键 = "enterprise.followRec.keepDays";
export const 默认沟通音频保留天 = 7;
export const 最长沟通音频保留天 = 180;
const 天数对 = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 最长沟通音频保留天;

/** 没设过 = 默认 7；存的值不对、或者读不出 = null 并记警告：调用方一律不删（删了找不回来，不能猜成 7） */
export async function 读沟通音频保留天(): Promise<number | null> {
  try {
    const 原 = (await 设置原值们([沟通音频保留天键])).get(沟通音频保留天键);
    if (原 === undefined) return 默认沟通音频保留天;
    const v = JSON.parse(原) as unknown;
    if (天数对(v)) return v;
    console.warn("[沟通录音] 保留天数的设置值不对，声音先不删，请系统管理员重设");
  } catch (e) {
    console.warn(`[沟通录音] 保留天数读不出，声音先不删：${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
  return null;
}

/** 留 天 天的话，此刻哪些已存沟通录音的声音到期了：清理一轮、调小前算段数共用 */
export const 到期沟通录音 = (天: number, 现在: number) => ({ purpose: "沟通", followUpId: { not: null }, endedAt: { lte: new Date(现在 - 天 * 86_400_000) } });

/** 系统管理员改天数（切换视图时不能改）。调小（或原值坏了）会删到东西的：确认段数 没带、或比现在要删的少，就不存、回 要删 */
export async function 设沟通音频保留天(me: Actor & { role: string }, 天: unknown, 确认段数?: unknown): Promise<{ ok: true } | { ok: false; error: string; 要删?: number }> {
  if (!能力("coach-recording")) return { ok: false, error: "录音功能关着，改不了保留天数" };
  if (!能改后台设置(me, await 权限组织()) || (await 正在切换视图())) return { ok: false, error: "只有系统管理员能改（切换视图时不能改）" };
  if (!天数对(天)) return { ok: false, error: `天数要是 1 到 ${最长沟通音频保留天} 的整数` };
  const 原 = await 读沟通音频保留天();
  if (天 !== 原) {
    const 要删 = 原 !== null && 天 > 原 ? 0 : await defaultClient.entCoachRecording.count({ where: { deletedAt: null, audioPurgedAt: null, ...到期沟通录音(天, Date.now()) } });
    if (要删 > (Number.isInteger(确认段数) ? (确认段数 as number) : 0)) return { ok: false, error: `会删掉 ${要删} 段已超期的声音，删了找不回来，要先确认`, 要删 };
    await setSetting(沟通音频保留天键, 天);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 沟通音频保留天键, summary: `沟通录音的声音改成保存后留 ${天} 天${要删 ? `，确认删掉已超期的 ${要删} 段` : ""}` });
  }
  return { ok: true };
}
