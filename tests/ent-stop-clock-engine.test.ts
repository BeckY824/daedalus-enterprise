/**
 * 按人停表引擎（T-0423）· 纯函数用例。不连库、不读真实时钟、不写日历日期字面量：
 * 日子 = 第 n 天（第 0 天是一个周一，用数字构造），一周七天按 n % 7（0 = 周一 … 5 = 周六、6 = 周日）；放假 / 调休上班用偏移量造。
 */
import { describe, it, expect } from "vitest";
import { 北京日 } from "./helpers/beijing-date";
import { 走表毫秒, 走表分钟, 到点, 此刻接收, 这天接收, 续走, 到点了, 预计到点, 默认停表设置, 旧口径设置, type 日历, type 停表上下文, type 停表设置 } from "@/lib/enterprise/stop-clock-engine";

const 时 = 3_600_000;
const 分 = 60_000;
const 零 = 4 * 24 * 时 - 8 * 时; // 第 0 天北京 00:00：从零点算起第 4 天（周一），0 = 周一 … 6 = 周日
const 日串 = (n: number) => 北京日(new Date(零 + n * 24 * 时 + 12 * 时));
const 刻 = (n: number, h: number, m = 0) => new Date(零 + n * 24 * 时 + h * 时 + m * 分);
const 日数 = (s: string) => Math.round((Date.parse(`${s}T00:00:00Z`) - Date.parse(`${日串(0)}T00:00:00Z`)) / (24 * 时));

function 造日历(选: { 放假?: number[]; 补班?: number[]; 夜里?: { 起: number; 止: number } | null } = {}): 日历 {
  const 放 = new Set(选.放假 ?? []);
  const 补 = new Set(选.补班 ?? []);
  return {
    日类型: (日) => {
      const n = 日数(日);
      const 周 = ((n % 7) + 7) % 7;
      if (放.has(n)) return 周 >= 5 ? "周末" : "节假日";
      if (补.has(n)) return "工作日";
      return 周 >= 5 ? "周末" : "工作日";
    },
    夜里: 选.夜里 === undefined ? { 起: 22, 止: 8.5 } : 选.夜里,
    下一天: (日) => 日串(日数(日) + 1),
  };
}
const 上下文 = (设: Partial<停表设置> = {}, 选: Parameters<typeof 造日历>[0] = {}, 请假: Array<[number, number]> = [], 例外: Record<number, boolean> = {}): 停表上下文 => ({
  设置: { ...默认停表设置, ...设 },
  请假: 请假.map(([a, b]) => ({ 起: 日串(a), 止: 日串(b) })),
  日例外: Object.fromEntries(Object.entries(例外).map(([k, v]) => [日串(+k), v])),
  日历: 造日历(选),
});

describe("走表：跨夜、跨周末、调休、节假日", () => {
  it("全关（旧口径）：周一 21:50 起 30 分钟，夜里 22:00–08:30 不走，只走 10 分钟到 22:00，接着周二 08:30 再走 20 分钟 = 08:50", () => {
    const c = 上下文(旧口径设置);
    expect(走表分钟(刻(0, 21, 50), 刻(1, 0), c)).toBe(10);
    expect(到点(刻(0, 21, 50), 30 * 分, c)).toEqual(刻(1, 8, 50));
  });
  it("跨周末：周五 21:50 起、周末关：周一 08:30 接着走 20 分钟", () => {
    const c = 上下文({ 周末: false });
    expect(到点(刻(4, 21, 50), 30 * 分, c)).toEqual(刻(7, 8, 50));
  });
  it("周末开：周六白天照走、夜里仍不走（夜间关）", () => {
    const c = 上下文({ 周末: true });
    expect(到点(刻(5, 10), 30 * 分, c)).toEqual(刻(5, 10, 30));
    expect(到点(刻(5, 21, 50), 30 * 分, c)).toEqual(刻(6, 8, 50));
  });
  it("夜间开：夜里也走，全天 24 小时", () => {
    const c = 上下文({ 夜间: true });
    expect(到点(刻(0, 21, 50), 30 * 分, c)).toEqual(刻(0, 22, 20));
    expect(此刻接收(刻(0, 3), c)).toBe(true);
  });
  it("节假日（周一到周五放假）按「节假日」开关，不按周末开关", () => {
    const 放假 = { 放假: [2] };
    expect(这天接收(日串(2), 上下文({ 节假日: false, 周末: true }, 放假))).toBe(false);
    expect(这天接收(日串(2), 上下文({ 节假日: true, 周末: false }, 放假))).toBe(true);
    expect(这天接收(日串(5), 上下文({ 节假日: true, 周末: false }, 放假))).toBe(false);
  });
  it("调休上班的周六算工作日：周末关也照走", () => {
    const c = 上下文({ 周末: false, 节假日: false }, { 补班: [5] });
    expect(到点(刻(5, 10), 30 * 分, c)).toEqual(刻(5, 10, 30));
  });
  it("接收线索总开关关 = 全停；开回来接着算", () => {
    expect(走表毫秒(刻(0, 9), 刻(0, 18), 上下文({ 接收: false }))).toBe(0);
    expect(到点(刻(0, 9), 30 * 分, 上下文({ 接收: false }), 5)).toBeNull();
  });
  it("长假全关：走不满返回 null，不死循环", () => {
    expect(到点(刻(0, 9), 30 * 分, 上下文({ 周末: false, 节假日: false, 接收: false }), 30)).toBeNull();
  });
});

describe("请假与按天点亮 / 点灭", () => {
  it("请假中不走，含两端日期；请假开关打开 = 请假期间也接收", () => {
    expect(走表毫秒(刻(1, 9), 刻(1, 18), 上下文({}, {}, [[1, 2]]))).toBe(0);
    expect(走表毫秒(刻(3, 9), 刻(3, 10), 上下文({}, {}, [[1, 2]]))).toBe(时);
    expect(走表毫秒(刻(1, 9), 刻(1, 10), 上下文({ 请假: true }, {}, [[1, 2]]))).toBe(时);
  });
  it("请假跨周末：周四 17:50 起 30 分钟，周四走 10 分钟后下班前进入请假，请假到下周一，周二 08:30 起再走 20 分钟", () => {
    const c = 上下文({ 周末: true }, {}, [[4, 7]]);
    expect(到点(刻(3, 17, 50), 30 * 分, c)).toEqual(刻(3, 18, 20));
    const d = 上下文({ 周末: true, 夜间: false }, {}, [[3, 7]]);
    expect(到点(刻(2, 21, 50), 30 * 分, d)).toEqual(刻(8, 8, 50));
  });
  it("请假中途改日期：已走的不回头改，只影响改完以后（续走）", () => {
    let c = 上下文({}, {}, [[3, 3]]);
    let s = { 已走: 0, 截至: 刻(2, 21, 50).getTime() };
    s = 续走(s, 刻(3, 12), c); // 周二 21:50 起，22:00 前走 10 分钟；周三（第 3 天，请假）不走
    expect(s.已走).toBe(10 * 分);
    c = 上下文({}, {}, []); // 当天中午把请假改没了
    s = 续走(s, 刻(3, 12, 20), c);
    expect(s.已走).toBe(30 * 分);
  });
  it("工作日不看例外（247：先点灭的休息日后来改成补班，照常走）；点亮某个周末 / 假日：那天走", () => {
    expect(这天接收(日串(1), 上下文({}, {}, [], { 1: false }))).toBe(true);
    expect(这天接收(日串(5), 上下文({ 周末: false }, {}, [], { 5: true }))).toBe(true);
  });
  it("请假压过点亮（225 口径：请假优先）", () => {
    expect(这天接收(日串(1), 上下文({}, {}, [[1, 1]], { 1: true }))).toBe(false);
  });
});

describe("中途改开关、夜间时段改了", () => {
  it("周末开关中途关掉：已走的留着，之后停", () => {
    let s = { 已走: 0, 截至: 刻(5, 10).getTime() };
    s = 续走(s, 刻(5, 10, 20), 上下文({ 周末: true }));
    expect(s.已走).toBe(20 * 分);
    s = 续走(s, 刻(5, 11), 上下文({ 周末: false }));
    expect(s.已走).toBe(20 * 分);
    s = 续走(s, 刻(7, 8, 40), 上下文({ 周末: false })); // 周一 08:30 起走 10 分钟
    expect(s.已走).toBe(30 * 分);
    expect(到点了(s, 30 * 分)).toBe(true);
  });
  it("免打扰关了（夜里 = null）：夜里全走；起止改了跟着改", () => {
    expect(走表毫秒(刻(0, 22), 刻(1, 8), 上下文({}, { 夜里: null }))).toBe(10 * 时);
    expect(走表毫秒(刻(0, 20), 刻(0, 23), 上下文({}, { 夜里: { 起: 21, 止: 7 } }))).toBe(1 * 时);
  });
  it("预计到点与续走一致", () => {
    const c = 上下文({ 周末: false });
    const s = { 已走: 5 * 分, 截至: 刻(4, 21, 55).getTime() };
    const 预 = 预计到点(s, 30 * 分, c)!;
    expect(预).toEqual(刻(7, 8, 50));
    expect(到点了(续走(s, 预, c), 30 * 分)).toBe(true);
    expect(到点了(续走(s, new Date(预.getTime() - 1), c), 30 * 分)).toBe(false);
  });
});

describe("区间性质：随机 300 组", () => {
  it("走表可加、不为负、不超过区间长度；到点与走表互逆", () => {
    let 种 = 12345;
    const 随 = () => ((种 = (种 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 300; i++) {
      const c = 上下文({ 夜间: 随() < 0.3, 周末: 随() < 0.5, 节假日: 随() < 0.5, 接收: 随() < 0.9 }, { 放假: [Math.floor(随() * 20)], 补班: [5 + 7 * Math.floor(随() * 3)] }, 随() < 0.3 ? [[Math.floor(随() * 10), 10 + Math.floor(随() * 5)]] : []);
      const a = new Date(零 + Math.floor(随() * 20 * 24 * 60) * 分);
      const m = new Date(a.getTime() + Math.floor(随() * 5 * 24 * 60) * 分);
      const b = new Date(m.getTime() + Math.floor(随() * 5 * 24 * 60) * 分);
      expect(走表毫秒(a, b, c)).toBe(走表毫秒(a, m, c) + 走表毫秒(m, b, c));
      expect(走表毫秒(a, b, c)).toBeLessThanOrEqual(b.getTime() - a.getTime());
      const 要 = Math.floor(随() * 600) * 分 + 分;
      const d = 到点(a, 要, c, 60);
      if (d) expect(走表毫秒(a, d, c)).toBe(要);
    }
  });
});
