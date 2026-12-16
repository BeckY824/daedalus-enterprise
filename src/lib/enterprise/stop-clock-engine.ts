/**
 * 按人停表引擎（T-0423 前半，Even E-1141 / E-1143 / E-1144 定稿）· 纯函数，不连库、不读真实时钟。
 *
 * 口径：每人四个开关（夜间 / 周末 / 节假日 / 请假）+ 接收线索总开关 + 按天点亮 / 点灭（付费）+ 请假起止日期（按天，不按小时）。
 *   开 = 接收（照常计时、提醒、转人、作废）；关 = 不提醒、不转人、不作废，停表，到下一个接收时段接着算（累计，不是重新计时）。
 * 一个钟看被等着处理的那一位；上级只收抄送，上级关了不停表（调用方传的永远是「被等的那位」的设置）。
 * 按天的钟（回收、冷项目、沉睡、转让申请）和联系人共享审核（2B）不进这里。
 *
 * 所有外部事实都注入：日历（哪天是工作日 / 周末 / 节假日、夜里时段）、时刻。全部按北京时间，没有夏令时。
 *
 * 日类型：不上班的日子里，周一到周五的算「节假日」，周六周日算「周末」（假期里的周六日按周末算——口径没细说，待确认）；调休上班日算工作日。
 * 开关关着（总开关默认关）时，调用方走「旧口径」（reply-overdue.ts 的 首条步后 等），本文件的 到点 在 关着 时原样回旧算法，见 对旧到点。
 */
export type 日类型 = "工作日" | "周末" | "节假日";

export type 停表设置 = {
  /** 首页「接收线索」总开关：关 = 全停 */
  接收: boolean;
  夜间: boolean;
  周末: boolean;
  节假日: boolean;
  /** 请假期间也接收（默认关） */
  请假: boolean;
};
/** 没存过的人：接收开、周末节假日开（E-1240 12-12 新成员默认开）、夜间关（免打扰照旧）、请假期间不接收 */
export const 默认停表设置: 停表设置 = { 接收: true, 夜间: false, 周末: true, 节假日: true, 请假: false };
/** 现在的老口径（全部关）：夜里、休息日都停，用来算上线那一刻在途的钟已走多少 */
export const 旧口径设置: 停表设置 = { 接收: true, 夜间: false, 周末: false, 节假日: false, 请假: false };

export type 请假段 = { 起: string; 止: string }; // 北京日 YYYY-MM-DD，含两端
export type 日例外 = Readonly<Record<string, boolean>>; // 北京日 → 点亮 true / 点灭 false（付费）

export type 日历 = {
  日类型(日: string): 日类型;
  /** 一天里夜里（免打扰）的时段，北京时间小时数（可带 .5）；免打扰关着 = null */
  夜里: { 起: number; 止: number } | null;
  下一天(日: string): string;
};

export type 停表上下文 = { 设置: 停表设置; 请假: readonly 请假段[]; 日例外: 日例外; 日历: 日历 };

const 分 = 60_000;
const 时 = 3_600_000;
const 京偏 = 8 * 时;
const 天 = 24 * 时;
const 北京日of = (ms: number): string => new Date(ms + 京偏).toISOString().slice(0, 10);
const 日零点 = (日: string): number => Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10)) - 京偏;

/** 这一天（整天）按日规则收不收：例外 > 请假 > 日类型 > 总开关。夜里另算 */
export function 这天接收(日: string, c: 停表上下文): boolean {
  if (!c.设置.接收) return false;
  const 例外 = c.日例外[日];
  if (例外 !== undefined) return 例外;
  if (!c.设置.请假 && c.请假.some((x) => x.起 <= 日 && 日 <= x.止)) return false;
  const 类 = c.日历.日类型(日);
  return 类 === "工作日" ? true : 类 === "周末" ? c.设置.周末 : c.设置.节假日;
}

/** 某一天里的分段 [开始ms, 结束ms, 接收]，按时间顺序铺满这一天 */
function 一天的段(日: string, c: 停表上下文): Array<[number, number, boolean]> {
  const 零 = 日零点(日);
  const 整天 = 这天接收(日, c);
  const n = c.日历.夜里;
  if (!n || c.设置.夜间 || !整天) return [[零, 零 + 天, 整天]];
  // 夜里不接收：把夜里时段切出去（起 > 止 跨零点，起 < 止 同天内）
  const a = 零 + n.起 * 时;
  const b = 零 + n.止 * 时;
  if (n.起 > n.止) return [[零, b, false], [b, a, true], [a, 零 + 天, false]];
  return [[零, a, true], [a, b, false], [b, 零 + 天, true]];
}

/** 此刻接收不接收（含夜里）。区间左闭右开 */
export function 此刻接收(t: Date, c: 停表上下文): boolean {
  const ms = t.getTime();
  for (const [s, e, 收] of 一天的段(北京日of(ms), c)) if (ms >= s && ms < e) return 收;
  return false;
}

/** t0→t1 之间走了多少分钟表（只算接收的时段；t1 ≤ t0 = 0；整数毫秒换成分钟不取整，返回毫秒更准，见 走表毫秒） */
export function 走表毫秒(t0: Date, t1: Date, c: 停表上下文): number {
  let 合 = 0;
  const 末 = t1.getTime();
  let 日 = 北京日of(t0.getTime());
  for (let k = 0; k < 800 && 日零点(日) < 末; k++, 日 = c.日历.下一天(日)) {
    for (const [s, e, 收] of 一天的段(日, c)) {
      if (!收) continue;
      const lo = Math.max(s, t0.getTime());
      const hi = Math.min(e, 末);
      if (hi > lo) 合 += hi - lo;
    }
  }
  return 合;
}
export const 走表分钟 = (t0: Date, t1: Date, c: 停表上下文): number => 走表毫秒(t0, t1, c) / 分;

/** 从 t0 起要再走 需要毫秒 的表，到点是哪一刻；上限天内走不满（长假全关）= null */
export function 到点(t0: Date, 需要毫秒: number, c: 停表上下文, 上限天 = 400): Date | null {
  if (需要毫秒 <= 0) return t0;
  let 剩 = 需要毫秒;
  let 日 = 北京日of(t0.getTime());
  for (let k = 0; k < 上限天; k++, 日 = c.日历.下一天(日)) {
    for (const [s, e, 收] of 一天的段(日, c)) {
      if (!收) continue;
      const lo = Math.max(s, t0.getTime());
      if (e <= lo) continue;
      const 有 = e - lo;
      if (有 >= 剩) return new Date(lo + 剩);
      剩 -= 有;
    }
  }
  return null;
}

/**
 * 在途的钟（上线 / 开关打开那一刻 S 已经在走的）：
 * 旧口径下它已走多少（走表毫秒 用 旧口径设置、没有请假和例外），封顶 需要 - 1 毫秒（旧口径还没到点的，不因换算法在 S 当场到点）；
 * 旧口径在 S 已到点的，原样已到点（不倒退，也不补发由调用方的「已发」标记管）。之后每次续走只加新口径下的增量。
 */
export type 钟状态 = { 已走: number; 截至: number };
export function 接管在途(起点: Date, S: Date, 需要毫秒: number, 旧: 停表上下文): 钟状态 {
  const 旧走 = 走表毫秒(起点, S, 旧);
  return { 已走: 旧走 >= 需要毫秒 ? 需要毫秒 : Math.min(旧走, 需要毫秒 - 1), 截至: S.getTime() };
}
/** 从状态续走到现在：只加「截至 → 现在」这一段在当前设置下的增量；设置中途改了，只影响这之后的增量，已走的不回头改 */
export function 续走(状态: 钟状态, 现在: Date, c: 停表上下文): 钟状态 {
  if (现在.getTime() <= 状态.截至) return 状态;
  return { 已走: 状态.已走 + 走表毫秒(new Date(状态.截至), 现在, c), 截至: 现在.getTime() };
}
export const 到点了 = (状态: 钟状态, 需要毫秒: number): boolean => 状态.已走 >= 需要毫秒;
/** 按当前设置预计到点时刻（只用来显示 / 排下一遍扫描，实际判到没到用 续走） */
export const 预计到点 = (状态: 钟状态, 需要毫秒: number, c: 停表上下文): Date | null => 到点(new Date(状态.截至), 需要毫秒 - 状态.已走, c);
