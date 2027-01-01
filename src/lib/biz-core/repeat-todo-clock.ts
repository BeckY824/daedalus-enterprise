/** 重复咨询二选一待办的钟（E-1001、E-1003）：落在免打扰里的那一步推到结束时刻，之后每步 +30 分钟；周末节假日不停。调用前先 刷新公司自定日() */
import { 在夜里, 北京时刻话 } from "@/lib/biz-core/cn-workday";
import { 顺延钟 } from "@/lib/biz-core/rest-clock";
const 分 = 60_000;
export const 步分钟 = 30;
export const 总步数 = 3;
export const 推出夜里 = (t: Date): Date => (在夜里(t) ? 顺延钟(t, true) : t);
export const 下一步 = (前: Date): Date => 推出夜里(new Date(前.getTime() + 步分钟 * 分));
const 走 = (起: Date, 步: number): Date => { let t = 起; for (let i = 0; i < 步; i++) t = 下一步(t); return t; };
export const 新待办的钟 = (现在: Date): { nextRemindAt: Date; dueAt: Date } => ({ nextRemindAt: 走(现在, 1), dueAt: 走(现在, 总步数) });
/** 库里存着的时刻落在夜里就挪出来；都不在夜里原样还 */
export function 挪出夜里(t: { nextRemindAt: Date | null; dueAt: Date }): { nextRemindAt: Date | null; dueAt: Date } {
  const { nextRemindAt: 次, dueAt: 到 } = t;
  if (!次) return { nextRemindAt: null, dueAt: 推出夜里(到) };
  if (!在夜里(次) && !在夜里(到)) return t;
  const 新次 = 推出夜里(次);
  if (到 < 次 && !在夜里(到)) return { nextRemindAt: 新次, dueAt: 到 };
  const 剩 = Math.min(总步数 - 1, Math.max(0, Math.ceil((到.getTime() - 次.getTime()) / (步分钟 * 分))));
  return { nextRemindAt: 新次, dueAt: new Date(Math.max(走(新次, 剩).getTime(), 推出夜里(到).getTime())) };
}
/** 提醒发出后的下一次：漏过的不补发 */
export const 提醒后下次 = (次: Date, 现在: Date): Date => { const t = 下一步(次); return t > 现在 ? t : 下一步(现在); };
export const 跨夜 = (t: { createdAt: Date; dueAt: Date }): boolean => t.dueAt.getTime() - t.createdAt.getTime() > (步分钟 * 总步数 + 1) * 分;
/** 跨夜的到点时刻写给人看：只写北京的月日和钟点 */
export const 到点话 = (t: Date): string => 北京时刻话(t).slice(5);
/** 撤销项目合并、待办还原成待选：给负责人留一步的选择窗口；窗口落在夜里的，早上先提醒，再给一样长才到点 */
export function 还原后的钟(现在: Date): { nextRemindAt: Date; dueAt: Date } {
  const 起 = new Date(现在.getTime() + 步分钟 * 分), 醒 = 推出夜里(起);
  return { nextRemindAt: 醒, dueAt: 醒 > 起 ? 下一步(醒) : 醒 };
}
