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
 * 日类型：不上班的日子里，周一到周五的算「节假日」，周六周日算「周末」；放假区间里的周六日、公司自定放假日算「节假日」（E-1144 第 7 条，真日历在 stop-clock-settings.ts）；调休上班日算工作日。
 * 设置会改：钟按「接收设置版本」（人、生效时刻、当时的开关 + 请假 + 例外）分段走，每段用当时那份；不接收「在途钟接管」，每步按上一步时刻现算。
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
  /** 一天里夜里（免打扰）的时段，北京时间小时数（可带 .5）；免打扰关着 = null（工作日用） */
  夜里: { 起: number; 止: number } | null;
  /** 非工作日（周末、节假日）的夜里：一律按设定的起止切，不看免打扰开没开（E-1244）；没给 = 同 夜里 */
  非工作日夜里?: { 起: number; 止: number } | null;
  /** 这条线索计时以来换下来的几份夜里时段（T-0469，quiet-hours.ts 在途算），和上面的一起切掉；没有 = 不给 */
  旧夜里?: { 工作日: readonly { 起: number; 止: number }[]; 非工作日: readonly { 起: number; 止: number }[] };
  下一天(日: string): string;
};

export type 停表上下文 = {
  设置: 停表设置; 请假: readonly 请假段[]; 日例外: 日例外; 日历: 日历;
  /** 夜里照常计时（约定了回复时间、被指定的那位，E-978 / E-1240 三稿）：夜里不停表，整天不接收的日子仍停；调用方按链的种类传 */
  夜里照常?: boolean;
};

const 分 = 60_000;
const 时 = 3_600_000;
const 京偏 = 8 * 时;
const 天 = 24 * 时;
const 北京日of = (ms: number): string => new Date(ms + 京偏).toISOString().slice(0, 10);
const 日零点 = (日: string): number => Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10)) - 京偏;

/** 这一天（整天）按日规则收不收：总开关 > 请假 > 例外 > 日类型。夜里另算 */
export function 这天接收(日: string, c: 停表上下文): boolean {
  if (!c.设置.接收) return false;
  if (!c.设置.请假 && c.请假.some((x) => x.起 <= 日 && 日 <= x.止)) return false; // 请假压过点亮（E-1144）
  const 类 = c.日历.日类型(日);
  if (类 === "工作日") return true; // 工作日不看例外（先点灭的休息日后来改成补班，那天照常走）
  const 例外 = c.日例外[日];
  if (例外 !== undefined) return 例外;
  return 类 === "周末" ? c.设置.周末 : c.设置.节假日;
}

/** 某一天里的分段 [开始ms, 结束ms, 接收]，按时间顺序铺满这一天 */
function 一天的段(日: string, c: 停表上下文): Array<[number, number, boolean]> {
  const 零 = 日零点(日);
  const 整天 = 这天接收(日, c);
  const n = c.日历.日类型(日) === "工作日" ? c.日历.夜里 : (c.日历.非工作日夜里 !== undefined ? c.日历.非工作日夜里 : c.日历.夜里);
  const 旧 = c.日历.旧夜里?.[c.日历.日类型(日) === "工作日" ? "工作日" : "非工作日"] ?? [];
  if ((!n && !旧.length) || c.设置.夜间 || c.夜里照常 || !整天) return [[零, 零 + 天, 整天]];
  if (!n || 旧.length) {
    // 几份夜里一起切：按所有起止切成小段，落在哪一份的夜里都不接收
    const 夜们 = n ? [n, ...旧] : 旧;
    const 夜里 = (h: number) => 夜们.some((m) => (m.起 > m.止 ? h >= m.起 || h < m.止 : h >= m.起 && h < m.止));
    const 点 = [...new Set([0, 24, ...夜们.flatMap((m) => [m.起, m.止])])].sort((x, y) => x - y);
    return 点.slice(1).map((h, i) => [零 + 点[i]! * 时, 零 + h * 时, !夜里(点[i]!)]);
  }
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

/** 一个人的设置版本：从 从（毫秒；第一份可以是 -Infinity）起用这份上下文，到下一份的 从 为止 */
export type 版本 = { 从: number; 上下文: 停表上下文 };
const 单版 = (c: 停表上下文 | readonly 版本[]): readonly 版本[] => (Array.isArray(c) ? (c as readonly 版本[]) : [{ 从: -Infinity, 上下文: c as 停表上下文 }]);
const 版本at = (vs: readonly 版本[], ms: number): 停表上下文 => {
  let 用 = vs[0]!.上下文;
  for (const v of vs) if (v.从 <= ms) 用 = v.上下文;
  return 用;
};
/** 分段 [开始ms, 结束ms, 上下文]：只取和 [t0, t1) 相交的，按时间顺序 */
function 分段们(t0: number, t1: number, vs: readonly 版本[]): Array<[number, number, 停表上下文]> {
  const 出: Array<[number, number, 停表上下文]> = [];
  vs.forEach((v, i) => {
    const lo = Math.max(t0, i === 0 ? -Infinity : v.从);
    const hi = Math.min(t1, i + 1 < vs.length ? vs[i + 1]!.从 : Infinity);
    if (hi > lo) 出.push([lo, hi, v.上下文]);
  });
  return 出;
}
/** 按版本分段的走表毫秒：每一段用当时那份设置 */
export function 走表毫秒分段(t0: Date, t1: Date, 版本们: readonly 版本[]): number {
  let 合 = 0;
  for (const [lo, hi, c] of 分段们(t0.getTime(), t1.getTime(), 版本们)) 合 += 走表毫秒(new Date(lo), new Date(hi), c);
  return 合;
}
/** 按版本分段的到点；最后一段不设终点，走不满（长假全关）= null */
export function 到点分段(t0: Date, 需要毫秒: number, 版本们: readonly 版本[], 上限天 = 400): Date | null {
  if (需要毫秒 <= 0) return t0;
  let 剩 = 需要毫秒;
  const 末 = t0.getTime() + 上限天 * 天;
  for (const [lo, hi, c] of 分段们(t0.getTime(), Infinity, 版本们)) {
    if (hi === Infinity) return 到点(new Date(lo), 剩, c, 上限天);
    const 有 = 走表毫秒(new Date(lo), new Date(Math.min(hi, 末)), c);
    if (有 >= 剩) return 到点(new Date(lo), 剩, c, 上限天);
    剩 -= 有;
  }
  return null;
}
/** 此刻接收（按版本取当时那份）：钟到点后真正去执行前都要过这一道（要提醒、转人、作废时再问一次） */
export const 此刻可执行 = (t: Date, c: 停表上下文 | readonly 版本[]): boolean => 此刻接收(t, 版本at(单版(c), t.getTime()));
/**
 * 到点且此刻可执行：钟走满 需要毫秒 的那一刻，若落在不接收的时刻（21:30 + 30 = 22:00），顺到下一个接收的时刻。
 * 返回 null = 停表中（走不满），调用方不当到点；Date = 已到点、可以执行的时刻（和已到点是两种结果，不要用 null 当「到了」）。
 */
export function 到点可执行(t0: Date, 需要毫秒: number, c: 停表上下文 | readonly 版本[], 上限天 = 400): Date | null {
  const vs = 单版(c);
  const d = 到点分段(t0, 需要毫秒, vs, 上限天);
  if (!d || 此刻可执行(d, vs)) return d;
  const 下 = 到点分段(d, 1, vs, 上限天); // 往后第一个接收的毫秒走完那一刻 = 接收时刻 + 1ms
  return 下 ? new Date(下.getTime() - 1) : null;
}

/** 钟的状态：已走毫秒 + 截至哪一刻；只在单份设置下续走用（有版本表时用 走表毫秒分段 / 到点分段，从上一步时刻现算） */
export type 钟状态 = { 已走: number; 截至: number };
/** 从状态续走到现在：只加「截至 → 现在」这一段在当前设置下的增量 */
export function 续走(状态: 钟状态, 现在: Date, c: 停表上下文): 钟状态 {
  if (现在.getTime() <= 状态.截至) return 状态;
  return { 已走: 状态.已走 + 走表毫秒(new Date(状态.截至), 现在, c), 截至: 现在.getTime() };
}
export const 到点了 = (状态: 钟状态, 需要毫秒: number): boolean => 状态.已走 >= 需要毫秒;
/** 按当前设置预计到点时刻（只用来显示 / 排下一遍扫描） */
export const 预计到点 = (状态: 钟状态, 需要毫秒: number, c: 停表上下文): Date | null => 到点(new Date(状态.截至), 需要毫秒 - 状态.已走, c);
