/**
 * 225 停表引擎修正 · 纯函数用例（分段版本、到点且可执行、非工作日夜里、请假压点亮、夜里照常）。
 * 日子 = 第 n 天（第 0 天是周一），不写日历日期，不读真实时钟。
 */
import { describe, it, expect } from "vitest";
import { 北京日 } from "./helpers/beijing-date";
import { 走表毫秒, 到点, 此刻接收, 这天接收, 默认停表设置, 到点分段, 走表毫秒分段, 到点可执行, 此刻可执行, type 日历, type 停表上下文, type 停表设置, type 版本 } from "@/lib/enterprise/stop-clock-engine";

const 时 = 3_600_000;
const 分 = 60_000;
const 零 = 4 * 24 * 时 - 8 * 时;
const 日串 = (n: number) => 北京日(new Date(零 + n * 24 * 时 + 12 * 时));
const 刻 = (n: number, h: number, m = 0) => new Date(零 + n * 24 * 时 + h * 时 + m * 分);
const 日数 = (s: string) => Math.round((Date.parse(`${s}T00:00:00Z`) - Date.parse(`${日串(0)}T00:00:00Z`)) / (24 * 时));
function 日历们(选: { 夜里?: { 起: number; 止: number } | null; 非工作日夜里?: { 起: number; 止: number } | null } = {}): 日历 {
  return {
    日类型: (日) => (((日数(日) % 7) + 7) % 7 >= 5 ? "周末" : "工作日"),
    夜里: 选.夜里 === undefined ? { 起: 22, 止: 8.5 } : 选.夜里,
    ...(选.非工作日夜里 !== undefined ? { 非工作日夜里: 选.非工作日夜里 } : {}),
    下一天: (日) => 日串(日数(日) + 1),
  };
}
const 上下文 = (设: Partial<停表设置> = {}, 请假: Array<[number, number]> = [], 例外: Record<number, boolean> = {}, 选: Parameters<typeof 日历们>[0] = {}, 额外: Partial<停表上下文> = {}): 停表上下文 => ({
  设置: { ...默认停表设置, ...设 },
  请假: 请假.map(([a, b]) => ({ 起: 日串(a), 止: 日串(b) })),
  日例外: Object.fromEntries(Object.entries(例外).map(([k, v]) => [日串(+k), v])),
  日历: 日历们(选),
  ...额外,
});

describe("5 到点且此刻可执行", () => {
  it("21:30 + 30 分钟 = 22:00 落在夜里：返回下一个接收时刻，不是 22:00", () => {
    const c = 上下文();
    expect(到点(刻(0, 21, 30), 30 * 分, c)).toEqual(刻(0, 22));
    expect(此刻接收(刻(0, 22), c)).toBe(false);
    expect(到点可执行(刻(0, 21, 30), 30 * 分, c)).toEqual(刻(1, 8, 30));
  });
  it("正常到点的原样返回；走不满 = null（停表中），和已到点是两种结果", () => {
    const c = 上下文();
    expect(到点可执行(刻(0, 10), 30 * 分, c)).toEqual(刻(0, 10, 30));
    expect(到点可执行(刻(0, 10), 30 * 分, 上下文({ 接收: false }), 20)).toBeNull();
  });
  it("此刻可执行：就是 此刻接收 按版本取当时那份", () => {
    const vs: 版本[] = [{ 从: -Infinity, 上下文: 上下文() }, { 从: 刻(0, 12).getTime(), 上下文: 上下文({ 接收: false }) }];
    expect(此刻可执行(刻(0, 11), vs)).toBe(true);
    expect(此刻可执行(刻(0, 13), vs)).toBe(false);
  });
});

describe("4 按时刻分段取版本", () => {
  const 老 = 上下文({}, [[0, 3]]); // 请假 0–3 日
  const 新 = 上下文({}, [[0, 0]]); // 12:00 改成只请第 0 天
  const vs: 版本[] = [{ 从: -Infinity, 上下文: 老 }, { 从: 刻(1, 12).getTime(), 上下文: 新 }];
  it("请假 0–3 日、第 1 天中午改成只请第 0 天：09:00–14:00 只有 12:00 以后的 120 分钟，不是 300", () => {
    expect(走表毫秒分段(刻(1, 9), 刻(1, 14), vs)).toBe(120 * 分);
    expect(走表毫秒(刻(1, 9), 刻(1, 14), 新)).toBe(300 * 分); // 只用最后一份会多算
  });
  it("到点分段：第 1 天 11:00 起要 80 分钟 → 13:20", () => {
    expect(到点分段(刻(1, 11), 80 * 分, vs)).toEqual(刻(1, 13, 20));
    expect(到点可执行(刻(1, 11), 80 * 分, vs)).toEqual(刻(1, 13, 20));
  });
  it("反复拨开关（每小时开关一次共 10 天）：钟照样走到点，走满恰好需要的量", () => {
    const 多: 版本[] = [{ 从: -Infinity, 上下文: 上下文() }];
    for (let i = 1; i < 240; i++) 多.push({ 从: 刻(0, 0).getTime() + i * 时, 上下文: 上下文({ 接收: i % 2 === 0 }) });
    const 要 = 600 * 分;
    const d = 到点分段(刻(0, 0), 要, 多)!;
    expect(d).not.toBeNull();
    expect(走表毫秒分段(刻(0, 0), d, 多)).toBe(要);
  });
});

describe("6 非工作日按设定的起止切夜里（不看免打扰开没开）", () => {
  const 选 = { 夜里: null, 非工作日夜里: { 起: 22, 止: 8.5 } };
  it("免打扰关着：工作日夜里照走；周六夜里不走（夜间关）", () => {
    const c = 上下文({ 周末: true }, [], {}, 选);
    expect(此刻接收(刻(0, 23), c)).toBe(true);
    expect(此刻接收(刻(5, 23), c)).toBe(false);
    expect(此刻接收(刻(5, 10), c)).toBe(true);
  });
  it("本人开了夜间：周六夜里也走", () => {
    expect(此刻接收(刻(5, 23), 上下文({ 周末: true, 夜间: true }, [], {}, 选))).toBe(true);
  });
});

describe("8 请假压过点亮；9 夜里照常", () => {
  it("请假的那天即使点亮也不接收；点亮的周末（没请假）接收", () => {
    expect(这天接收(日串(5), 上下文({ 周末: false }, [[5, 5]], { 5: true }))).toBe(false);
    expect(这天接收(日串(5), 上下文({ 周末: false }, [], { 5: true }))).toBe(true);
  });
  it("夜里照常（约定回复被指定的人）：夜间关着夜里也走；整天不接收的日子仍不走", () => {
    const c = 上下文({ 周末: false }, [], {}, {}, { 夜里照常: true });
    expect(此刻接收(刻(0, 23), c)).toBe(true);
    expect(此刻接收(刻(5, 23), c)).toBe(false);
    expect(到点(刻(0, 21, 50), 30 * 分, c)).toEqual(刻(0, 22, 20));
  });
});
