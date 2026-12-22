/**
 * 免打扰时段（E-978 第 4 条；T-0469 起设置里能改）的纯函数和进程里那一份，全站只在这里定。界面也引，不碰库、不引别的业务模块。
 * 开关 + 起止时刻（北京时间，整点或半点）。默认开、22:00–08:30；开关关 = 夜里也照常计时（周末、节假日不归它管）。
 * Setting 存 { 起, 止 }（小时数，如 8.5 = 08:30）；坏值、没设 = 默认。随 cn-workday.ts 刷新公司自定日 从库里读；老引用仍从 cn-workday 拿。
 * 跟着它走的：超时提醒 / 自动转、线索验证时限、未读抄送、共享确认提醒、停表日历、分配时段，以及早间提醒时刻（morning-notice-time.ts，= 止）。
 * 不跟着走的（另一回事）：到期提醒 09:00（due-notice.ts）、下一步时间默认 08:30（next-step-time.ts）、夜扫 00:05、备份避让窗口。
 */
const 京偏 = 8 * 3_600_000;

export const 免打扰key = "enterprise.quiet_hours";
/** 开关 = 组织规则「免打扰」（rules-table.ts）那一行；没拨过 = 开；存的是 JSON false = 关 */
export const 免打扰开关key = "enterprise.rule.quiet_hours";
export type 免打扰时段 = { 起: number; 止: number };
export type 免打扰设定 = 免打扰时段 & { 开着: boolean };
export const 默认免打扰: 免打扰设定 = { 开着: true, 起: 22, 止: 8.5 };

const 是半点 = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x * 2) && x >= 0 && x < 24;
let 免打扰现 = 默认免打扰;
export function 规整免打扰(v: unknown, 开关?: unknown): 免打扰设定 {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const 起 = 是半点(o.起) ? o.起 : 默认免打扰.起;
  const 止 = 是半点(o.止) ? o.止 : 默认免打扰.止;
  return { 开着: 开关 !== false, ...(起 === 止 ? { 起: 默认免打扰.起, 止: 默认免打扰.止 } : { 起, 止 }) };
}
export const 设免打扰 = (v: unknown, 开关?: unknown): void => { 免打扰现 = 规整免打扰(v, 开关); };
export const 读免打扰 = (): 免打扰设定 => 免打扰现;

/** 小时数写成 HH:MM */
export const 钟点话 = (h: number): string => `${String(Math.floor(h)).padStart(2, "0")}:${h % 1 ? "30" : "00"}`;
export const 时段话 = (m: 免打扰时段): string => `${钟点话(m.起)}–${钟点话(m.止)}`;

/** 结束只能在这个范围：早间汇总跟着结束时刻发，太早会撞上 00:05 夜扫和 00:15–03:50 备份，太晚当天上午就收不到 */
export const 结束最早 = 5;
export const 结束最晚 = 12;
export const 最长小时 = 16;
/** 设置里填的起止有没有问题：没有 = null，有 = 给人看的一句。起止相同不当「全天」也不当「不要免打扰」，直接拦下 */
export function 免打扰时段问题(v: unknown): string | null {
  const { 起, 止 } = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (!是半点(起) || !是半点(止)) return "免打扰的开始和结束要选整点或半点";
  if (起 === 止) return "免打扰的开始和结束不能相同；夜里不想免打扰，请直接关掉这个开关";
  if (止 < 结束最早 || 止 > 结束最晚) return `免打扰的结束要在 ${钟点话(结束最早)} 到 ${钟点话(结束最晚)} 之间，早上的汇总提醒在这个时刻发`;
  if ((止 - 起 + 24) % 24 > 最长小时) return `免打扰最长 ${最长小时} 小时，看看开始和结束是不是填反了`;
  return null;
}

/** 只看免打扰设的起止（不管开关开没开）：休息日照常计时的白天范围用它——免打扰关了，周末也不变成全天（E-1244：周末白天 08:30–22:00），改了时段跟着改 */
export function 在夜里时段(t: Date): boolean {
  const { 起, 止 } = 免打扰现;
  const 墙 = new Date(t.getTime() + 京偏);
  const h = 墙.getUTCHours() + 墙.getUTCMinutes() / 60; // 止 可以是半点（默认 08:30 = 8.5）
  return 起 > 止 ? h >= 起 || h < 止 : h >= 起 && h < 止;
}
/** 北京时间夜里（免打扰 [起, 止) 点，开关关 = 没有夜里，E-978 1A）；周末、节假日不归它管 */
export const 在夜里 = (t: Date): boolean => 免打扰现.开着 && 在夜里时段(t);

/**
 * 说明文字里按默认时段（22:00–08:30）写的钟点，换成现在设的：下午以后的钟点跟着开始挪，上午的跟着结束挪（例：09:00 = 结束后 30 分钟）。
 * 只用在讲免打扰、早间提醒的那几段说明；时段是默认的原样返回
 */
export function 按时段写(文: string, 时段: 免打扰时段 | undefined): string {
  if (!时段 || (时段.起 === 默认免打扰.起 && 时段.止 === 默认免打扰.止)) return 文;
  return 文.replace(/(\d{1,2}):(\d{2})/g, (_, h: string, m: string) => {
    const 差 = +h >= 12 ? 时段.起 - 默认免打扰.起 : 时段.止 - 默认免打扰.止;
    const 分 = (+h * 60 + +m + 差 * 60 + 1440) % 1440;
    return `${String(Math.floor(分 / 60)).padStart(2, "0")}:${String(分 % 60).padStart(2, "0")}`;
  });
}
