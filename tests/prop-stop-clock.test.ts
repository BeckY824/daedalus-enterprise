import { describe, it } from "vitest";
import fc from "fast-check";
import { 走表毫秒, 到点, 走表毫秒分段, 到点分段, 到点可执行, 此刻可执行, 续走, type 停表上下文, type 版本 } from "@/lib/enterprise/stop-clock-engine";
import { 新待办的钟, 挪出夜里, 还原后的钟, 下一步, 步分钟 } from "@/lib/enterprise/repeat-todo-clock";
import { 在夜里 } from "@/lib/enterprise/cn-workday";

/* 属性测试：不一条条列情况，只写「不管怎么设都该成立的规矩」，由 fast-check 造几百种组合去找反例。
   来由：重复咨询夜里停表漏做（T-1795）、首页倒计时和后台扫描各算一套对不上（1230 批踩坑 38）。
   种子固定，每次跑的是同一批组合；报红时把打印的反例原样写成一条普通用例再修。 */
const 分 = 60_000, 天 = 86_400_000;
const 起点 = 1_700_000_000_000; // 注入的固定时钟
const 参 = { seed: 1230, numRuns: 400 };

const 北京日 = (ms: number) => new Date(ms + 8 * 3_600_000).toLocaleDateString("sv-SE", { timeZone: "UTC" });
const 日序 = (日: string) => Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10)) / 天;
const 时段 = fc.tuple(fc.integer({ min: 0, max: 47 }), fc.integer({ min: 0, max: 47 })).filter(([a, b]) => a !== b).map(([a, b]) => ({ 起: a / 2, 止: b / 2 }));
const 上下文: fc.Arbitrary<停表上下文> = fc.record({
  设置: fc.record({ 接收: fc.constant(true), 夜间: fc.boolean(), 周末: fc.boolean(), 节假日: fc.boolean(), 请假: fc.boolean() }),
  节: fc.uniqueArray(fc.integer({ min: 0, max: 30 }), { maxLength: 8 }),
  假: fc.option(fc.tuple(fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 5 })), { nil: undefined }),
  夜: fc.option(时段, { nil: null }), 非夜: fc.option(时段, { nil: null }), 照常: fc.boolean(),
}).map(({ 设置, 节, 假, 夜, 非夜, 照常 }) => {
  const 零 = 日序(北京日(起点));
  return {
    设置, 日例外: {}, 夜里照常: 照常,
    请假: 假 ? [{ 起: 北京日(起点 + 假[0] * 天), 止: 北京日(起点 + (假[0] + 假[1]) * 天) }] : [],
    日历: {
      日类型: (日: string) => { const n = 日序(日), 周 = (n + 4) % 7; return 节.includes(n - 零) ? "节假日" : 周 === 0 || 周 === 6 ? "周末" : "工作日"; },
      夜里: 夜, 非工作日夜里: 非夜, 下一天: (日: string) => 北京日((日序(日) + 1) * 天),
    },
  } as 停表上下文;
});
const 时刻 = fc.integer({ min: 0, max: 14 * 24 * 60 }).map((m) => new Date(起点 + m * 分));
const 需要 = fc.integer({ min: 1, max: 5 * 24 * 60 }).map((m) => m * 分);
const 版本们: fc.Arbitrary<版本[]> = fc.tuple(上下文, fc.array(fc.tuple(fc.integer({ min: 1, max: 10 * 24 * 60 }), 上下文), { maxLength: 3 })).map(([头, 后]) => [
  { 从: -Infinity, 上下文: 头 }, ...后.sort((a, b) => a[0] - b[0]).filter((x, i, l) => !i || x[0] !== l[i - 1]![0]).map(([m, c]) => ({ 从: 起点 + m * 分, 上下文: c })),
]);

describe("停表引擎：不管怎么设都该成立", () => {
  it("到点那一刻，正好走满要走的；早一毫秒都不满", () => {
    fc.assert(fc.property(上下文, 时刻, 需要, (c, t, n) => {
      const d = 到点(t, n, c);
      return d === null || (走表毫秒(t, d, c) === n && 走表毫秒(t, new Date(d.getTime() - 1), c) === n - 1);
    }), 参);
  });
  it("中途在哪一刻断开再接着算，总数不变（关页面、重启、换一处算都一样）", () => {
    fc.assert(fc.property(上下文, 时刻, 时刻, 时刻, (c, a, b, d) => {
      const [x, y, z] = [a, b, d].sort((p, q) => p.getTime() - q.getTime()) as [Date, Date, Date];
      const 整 = 走表毫秒(x, z, c);
      return 整 === 走表毫秒(x, y, c) + 走表毫秒(y, z, c) && 续走(续走({ 已走: 0, 截至: x.getTime() }, y, c), z, c).已走 === 整;
    }), 参);
  });
  it("改过几次设置：到点仍正好走满，而且排出来的执行时刻一定在接收时段里、不早于到点", () => {
    fc.assert(fc.property(版本们, 时刻, 需要, (vs, t, n) => {
      const d = 到点分段(t, n, vs), x = 到点可执行(t, n, vs);
      if (d === null) return x === null;
      return 走表毫秒分段(t, d, vs) === n && (x === null || (此刻可执行(x, vs) && x >= d && 走表毫秒分段(d, x, vs) === 0));
    }), 参);
  });
});

describe("重复咨询二选一待办的钟：不管几点来都该成立", () => {
  it("新待办、撤销还原：提醒和到点都不在夜里，提醒在前，至少留一步", () => {
    fc.assert(fc.property(时刻, (t) => [新待办的钟(t), 还原后的钟(t)].every((z) =>
      !在夜里(z.nextRemindAt) && !在夜里(z.dueAt) && z.nextRemindAt <= z.dueAt && z.dueAt.getTime() - t.getTime() >= 步分钟 * 分)), 参);
  });
  it("库里存着什么都行：挪出夜里以后不在夜里，再挪一次不变，不会比原来早", () => {
    fc.assert(fc.property(时刻, fc.integer({ min: 0, max: 180 }), fc.boolean(), (次, 差, 有次) => {
      const 原 = { nextRemindAt: 有次 ? 次 : null, dueAt: new Date(次.getTime() + 差 * 分) };
      const 一 = 挪出夜里(原), 二 = 挪出夜里(一);
      return !在夜里(一.dueAt) && (!一.nextRemindAt || (!在夜里(一.nextRemindAt) && 一.nextRemindAt >= 次)) && 一.dueAt >= 原.dueAt
        && +二.dueAt === +一.dueAt && +(二.nextRemindAt ?? 0) === +(一.nextRemindAt ?? 0);
    }), 参);
  });
  it("下一步永远往后，至少隔一步", () => {
    fc.assert(fc.property(时刻, (t) => 下一步(t).getTime() - t.getTime() >= 步分钟 * 分), 参);
  });
});
