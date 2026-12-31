import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 机器探针, 单人中位, 机器系数, 有效线, 超线清单 } from "../scripts/perf/gate-line.mjs";

/* 速度闸门机器系数（T-0726）。数据全是数字，不含日期、客户信息。 */
const 基准 = { probeRefMs: 100, singleRefMs: 37, maxFactor: 1.5 };
const 线 = 400;
const 页 = (obj: Record<string, number>) => Object.fromEntries(Object.entries(obj).map(([k, p95]) => [k, { p95 }]));
const 单人 = (p50: number) => Object.fromEntries(["首页", "客户列表", "客户搜索", "客户详情", "跟进计划"].flatMap((n) => ["HTML", "RSC"].map((m) => [`${n} ${m}`, { p50 }])));

// 快机上没变的代码：各页 p95（ms，取 12-21 CI 快机的量级）
const 快机健康 = { "首页 HTML": 200, "首页 RSC": 190, "客户列表 HTML": 240, "客户列表 RSC": 200, "客户搜索 HTML": 290, "客户详情 HTML": 280, "跟进计划 RSC": 220 };
const 放大 = (o: Record<string, number>, k: number) => Object.fromEntries(Object.entries(o).map(([n, v]) => [n, +(v * k).toFixed(1)]));

describe("机器系数", () => {
  it("快机：系数 1，线不动", () => {
    const m = 机器系数({ 探针: [98, 101], 单人: 36, 基准 });
    expect(m.factor).toBe(1);
    expect(有效线(线, m.factor)).toBe(400);
  });

  it("慢机（探针和单人基线都慢 30%）：线放宽 30%", () => {
    const m = 机器系数({ 探针: [130, 135], 单人: 48.1, 基准 });
    expect(m.factor).toBeCloseTo(1.3, 2);
    expect(有效线(线, m.factor)).toBeCloseTo(520, 0);
  });

  it("探针取两次里小的（偏保守）", () => {
    expect(机器系数({ 探针: [100, 160], 单人: 56, 基准 }).factor).toBe(1);
  });

  it("只有一个说慢不放宽：探针慢但应用单人基线正常、或相反，都取小的", () => {
    expect(机器系数({ 探针: 140, 单人: 36, 基准 }).factor).toBe(1);
    expect(机器系数({ 探针: 99, 单人: 55, 基准 }).factor).toBe(1);
  });

  it("上限 1.5：机器慢 3 倍也只放宽到 600", () => {
    const m = 机器系数({ 探针: 300, 单人: 111, 基准 });
    expect(m.factor).toBe(1.5);
    expect(有效线(线, m.factor)).toBe(600);
  });

  it("基准没填 / 探针量不出：不放宽（只收不放）", () => {
    expect(机器系数({ 探针: 300, 单人: 111, 基准: { probeRefMs: 0, singleRefMs: 37, maxFactor: 1.5 } })).toMatchObject({ factor: 1, calibrated: false });
    expect(机器系数({ 探针: null, 单人: 111, 基准 }).factor).toBe(1);
    expect(机器系数({ 探针: [NaN], 单人: 111, 基准 }).factor).toBe(1);
  });

  it("单人基线中位数：一两页变慢推不动它", () => {
    const s = 单人(30) as Record<string, { p50: number }>;
    s["客户列表 HTML"].p50 = 90;
    s["客户列表 RSC"].p50 = 90;
    expect(单人中位(s)).toBe(30);
  });
});

describe("真回归仍然红（不因放宽被吞）", () => {
  const 快 = 机器系数({ 探针: 100, 单人: 37, 基准 });
  // 慢机：探针 / 单人基线都慢 1.3x；12-21 实测同一代码慢机上 p95 比快机放大约 1.4–1.8x，取 1.6
  const 慢 = 机器系数({ 探针: 130, 单人: 48.1, 基准 });
  const 慢机健康 = 放大(快机健康, 1.6);

  it("基础：快机健康绿、慢机健康（1.6x）在放宽后也绿", () => {
    expect(超线清单(页(快机健康), 有效线(线, 快.factor))).toEqual([]);
    expect(超线清单(页(慢机健康), 400)).not.toEqual([]); // 不放宽就是原来的误红
    expect(超线清单(页(慢机健康), 有效线(线, 慢.factor))).toEqual([]);
  });

  it("仓库里真在用的基准：全站慢 2 倍、客户列表慢 2 倍，快机慢机都红", () => {
    const 真 = JSON.parse(fs.readFileSync(path.join(__dirname, "../scripts/perf/machine-ref.json"), "utf8"));
    expect(真.maxFactor).toBeLessThanOrEqual(1.5);
    const 慢机系数 = 机器系数({ 探针: 144, 单人: 37 * 1.6, 基准: 真 }).factor;
    expect(超线清单(页(放大(快机健康, 1.6)), 有效线(线, 慢机系数))).toEqual([]); // 慢机上没变的代码不误红
    for (const [探针, 机器慢] of [[90, 1], [130, 1.6], [144, 1.6]] as const) {
      const 健康 = 放大(快机健康, 机器慢);
      const 全慢 = 机器系数({ 探针, 单人: 37 * 机器慢 * 2, 基准: 真 });
      expect(超线清单(页(放大(健康, 2)), 有效线(线, 全慢.factor))).not.toEqual([]);
      const 一页慢 = 机器系数({ 探针, 单人: 37 * 机器慢, 基准: 真 });
      expect(超线清单(页({ ...健康, "客户列表 HTML": 480 * 机器慢 }), 有效线(线, 一页慢.factor))).not.toEqual([]);
    }
  });

  it("快机上客户列表慢 2 倍：红", () => {
    const 坏 = { ...快机健康, "客户列表 HTML": 480 };
    expect(超线清单(页(坏), 有效线(线, 快.factor))).toEqual(["客户列表 HTML p95 480 ms"]);
  });

  it("慢机上客户列表慢 2 倍：红（放宽后线 520，慢机健康 384，坏的 768）", () => {
    const 坏 = { ...慢机健康, "客户列表 HTML": 慢机健康["客户列表 HTML"] * 2 };
    expect(超线清单(页(坏), 有效线(线, 慢.factor))).toEqual(["客户列表 HTML p95 768 ms"]);
  });

  it("慢机上客户列表慢 1.5 倍（384 → 576）：红；首页慢 1.5 倍（320 → 480）不红——这种幅度快机上线 400 本来也不拦", () => {
    const 列表坏 = { ...慢机健康, "客户列表 HTML": 慢机健康["客户列表 HTML"] * 1.5 };
    expect(超线清单(页(列表坏), 有效线(线, 慢.factor))).toEqual(["客户列表 HTML p95 576 ms"]);
    const 首页坏 = { ...快机健康, "首页 HTML": 快机健康["首页 HTML"] * 1.5 };
    expect(超线清单(页(首页坏), 400)).toEqual([]); // 对照：快机上放宽前就不拦
  });

  it("全站一起慢 2 倍（中间件 / 外壳 / 鉴权回归）：探针没变，系数 1，线不动，照红", () => {
    const m = 机器系数({ 探针: 100, 单人: 74, 基准 }); // 单人基线翻倍，但探针没动
    expect(m.factor).toBe(1);
    const 坏 = 放大(快机健康, 2);
    expect(超线清单(页(坏), 有效线(线, m.factor)).length).toBeGreaterThanOrEqual(4);
  });

  it("机器慢到上限以外（探针 3 倍）：线封顶 600，p95 到 1000 照红", () => {
    const m = 机器系数({ 探针: 300, 单人: 111, 基准 });
    expect(超线清单(页({ "首页 HTML": 1027 }), 有效线(线, m.factor))).toEqual(["首页 HTML p95 1027 ms"]);
  });
});

describe("回放 12-21 前后 CI 速度闸门 B 的 32 轮（第一台与重测）", () => {
  // [单人基线各项 p50 中位 ms, 该轮各页 p95 最大值 ms]；用单人基线代替探针系数回放（假设探针与它同向，推断，未在 CI 验证探针）
  const 轮: Array<[number, number]> = [[28.8, 223.1], [32.2, 183.4], [36.1, 228.8], [37.3, 223.9], [37.6, 235.8], [38.2, 275.3], [38.8, 251.4], [38.9, 239.1], [39.2, 291.4], [42.6, 319.8], [43.5, 307.6], [44.0, 335.6], [46.3, 445.0], [47.0, 510.6], [47.3, 419.3], [47.5, 504.8], [47.8, 577.7], [48.0, 411.7], [48.3, 436.2], [48.4, 484.8], [48.5, 442.0], [48.7, 517.4], [49.2, 526.6], [49.5, 541.9], [49.9, 481.0], [50.1, 575.8], [50.8, 436.1], [51.0, 506.5], [51.6, 550.6], [54.1, 550.2], [54.6, 556.2], [62.7, 1026.8]];
  const 红 = (s: number, m: number, 校正: boolean) => m >= 有效线(线, 校正 ? 机器系数({ 探针: s * (100 / 37), 单人: s, 基准 }).factor : 1);

  it("原来 20 轮红，放宽后只剩 5 轮（含 1000 ms 的坏机器）", () => {
    expect(轮.filter(([s, m]) => 红(s, m, false)).length).toBe(20);
    const 剩 = 轮.filter(([s, m]) => 红(s, m, true));
    expect(剩.length).toBe(5);
    expect(剩.some(([, m]) => m > 1000)).toBe(true);
  });

  it("健康快机的那些轮（单人基线 ≤ 37）一轮都不红，放宽也没把线抬高", () => {
    for (const [s, m] of 轮.filter(([s]) => s <= 37)) {
      expect(红(s, m, true)).toBe(false);
      expect(有效线(线, 机器系数({ 探针: s * (100 / 37), 单人: s, 基准 }).factor)).toBe(400);
    }
  });
});

describe("探针与接线", () => {
  it("探针先热身、再按次数各量一轮，取中位（注入时钟）", () => {
    const 耗时 = [10, 99, 12, 11, 500, 13];
    let 轮 = -1;
    let 开始 = true;
    let t = 0;
    const ms = 机器探针(5, () => {
      if (开始) { 轮++; 开始 = false; return t; }
      开始 = true; t += 耗时[轮]; return t;
    });
    expect(ms).toBe(12); // 前 5 轮 10 99 12 11 500 → 排序 10 11 12 99 500 → 中位 12
  });

  it("基准文件齐全，上限不超过 2（再大就把真回归吞了）", () => {
    const 文件 = JSON.parse(fs.readFileSync(path.join(__dirname, "../scripts/perf/machine-ref.json"), "utf8"));
    expect(文件.singleRefMs).toBeGreaterThan(0);
    expect(文件.probeRefMs).toBeGreaterThanOrEqual(0);
    expect(文件.maxFactor).toBeGreaterThanOrEqual(1);
    expect(文件.maxFactor).toBeLessThanOrEqual(2);
  });

  it("enterprise-p95.mjs 接了系数；出错数、首屏 JS 仍直接判红、不受系数影响", () => {
    const src = fs.readFileSync(path.join(__dirname, "../scripts/perf/enterprise-p95.mjs"), "utf8");
    expect(src).toContain("机器系数({");
    expect(src).toContain("超线清单(结果.load.pages, 有效门槛)");
    expect(src).toContain("超.push(...包超)");
    expect(src).toContain("结果.pass = 超.length === 0 && 结果.load.all.errors === 0");
  });
});
