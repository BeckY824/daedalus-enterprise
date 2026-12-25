/**
 * 企业版录音 · 停用清理设置（T-1150）：清理一轮、收起录音的放回、登录后外壳的本机暂存清理共用这一份判断。
 * Setting 保留旧录音键 没设或 "0" = 照常清理；"1" 和别的任何值 = 停用清理（删掉的声音找不回来，拿不准就不删）。没有设置页入口，直接写库。
 * 改回来的时刻记在 改回记号键（Setting，不加库字段）：停用时见一次记一次「停」，改回来以后第一次见到时换成那一刻。
 *   系统收起的录音从这一刻起重新给足原来的期限。记的时刻只会晚于真正改回的时刻，不会让期限变短。
 */
import { defaultClient } from "@/lib/prisma";

export const 保留旧录音键 = "enterprise.coachRec.keepOld";
export const 改回记号键 = "enterprise.coachRec.keepOld.since";

/** 现读库、不走设置缓存：直接写库的键，写完下一次就认 */
const 读 = async (key: string) => (await defaultClient.setting.findUnique({ where: { key }, select: { value: true } }))?.value;
const 是停用 = (值: string | undefined) => 值 !== undefined && 值 !== "0";

/** 页面读法：只读不记、不写日志；读库出错按停用（本机的片清掉了找不回来） */
export async function 页面停用清理(): Promise<boolean> {
  try { return 是停用(await 读(保留旧录音键)); } catch { return true; }
}

/** 停用中；改回 = 从停用改回来的时刻（毫秒），从没停用过是 0。读库出错照抛，调用方一条不删 */
export async function 停用状态(现在: number): Promise<{ 留旧: boolean; 改回: number }> {
  const 值 = await 读(保留旧录音键);
  if (是停用(值)) {
    if (值 !== "1" && 值 !== '"1"') console.warn(`[录音清理] 设置 ${保留旧录音键} 的值认不出：${JSON.stringify(值!.slice(0, 50))}，按停用清理办（不删、不清、不提醒）`);
    await defaultClient.setting.upsert({ where: { key: 改回记号键 }, update: { value: "停" }, create: { key: 改回记号键, value: "停" } });
    return { 留旧: true, 改回: 0 };
  }
  const 记 = await 读(改回记号键);
  if (记 === undefined) return { 留旧: false, 改回: 0 };
  const 时 = Number(记);
  if (记.trim() && Number.isFinite(时)) return { 留旧: false, 改回: 时 };
  // 「停」或认不出的：从现在起算。条件带原值，两处同时见到只记先到的那个
  await defaultClient.setting.updateMany({ where: { key: 改回记号键, value: 记 }, data: { value: String(现在) } });
  return { 留旧: false, 改回: 现在 };
}
