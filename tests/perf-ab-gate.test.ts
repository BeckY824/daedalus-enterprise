import { describe, it, expect } from "vitest";
import { 比前后, 该复判, 判, 写报告 } from "../scripts/perf/ab-gate.mjs";

/* 速度闸门复判：同一台机器上改前改后轮流压，比前后。数字全是编的。 */
const 页 = (p: Record<string, number>, 几成: number) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { p95: v, p50: v * 几成 }]));
const 次 = (p: Record<string, number>, errors = 0, 单 = p) => ({ load: { all: { errors }, pages: 页(p, 0.4) }, single: 页(单, 0.2) });
const 三 = (p: Record<string, number>) => [次(p), 次(p), 次(p)];
const 快 = { 首页: 200, 列表: 210, 搜索: 220, 详情: 205 };
const 乘 = (p: Record<string, number>, n: number) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v * n]));

describe("同机比前后（scripts/perf/ab-gate.mjs）", () => {
  it("机器慢一倍半、两版一样：不红，并列出超线的页", () => {
    const r = 比前后(三(乘(快, 1.5)), 三(乘(快, 1.5)), 300);
    expect(r.红).toBe(false);
    expect(r.超线页).toHaveLength(4);
  });
  it("慢机上某一页真慢 20%：红，写明是哪页", () => {
    const 慢 = 乘(快, 1.6);
    const r = 比前后(三({ ...慢, 列表: 慢.列表 * 1.2 }), 三(慢), 300);
    expect(r.红).toBe(true);
    expect(r.原因.join()).toContain("列表");
    expect(r.原因.join()).not.toContain("详情");
  });
  it("每页都慢 10%（单页不到 15%）又超线：红", () => {
    expect(比前后(三(乘(快, 1.65)), 三(乘(快, 1.5)), 300).原因.join()).toContain("各页平均慢 10%");
  });
  it("p95 自己晃（同一份代码单页差四成、平均差一成半）：三次没有次次都慢，p50 一样，不红", () => {
    const 晃 = (n: number) => ({ load: { all: { errors: 0 }, pages: Object.fromEntries(Object.entries(快).map(([k, v]) => [k, { p95: v * n, p50: v * 0.4 }])) }, single: 页(快, 0.2) });
    expect(比前后([晃(1.5), 晃(2.1), 晃(2.3)], [晃(1.6), 晃(1.5), 晃(1.5)], 300)).toMatchObject({ 红: false });
  });
  it("只有 p95 三次都高两成、p50 都一样：是运气，不红；同一页 30 人的 p50 也次次慢，才红", () => {
    const 慢 = 乘(快, 1.6);
    const 多人 = (p95: number, p50: number) => Array.from({ length: 3 }, () => ({ load: { all: { errors: 0 }, pages: { ...页(慢, 0.4), 列表: { p95: 慢.列表 * p95, p50: 慢.列表 * 0.4 * p50 } } }, single: 页(慢, 0.2) }));
    expect(比前后(多人(1.2, 1), 三(慢), 300).红).toBe(false);
    expect(比前后(多人(3, 1), 三(慢), 300).原因.join()).toContain("列表 p95"); // 只有少数角色慢：p50 不动，p95 慢三倍也要红
    expect(比前后(多人(1.2, 1.1), 三(慢), 300).原因.join()).toContain("列表 p95");
  });
  it("p95 看不出、单人打开次次都慢两成：红，写明是单人打开慢", () => {
    const 慢 = 乘(快, 1.6);
    expect(比前后(Array.from({ length: 3 }, () => 次(慢, 0, 乘(慢, 1.2))), 三(慢), 300).原因.join()).toContain("首页 单人打开慢 20%");
  });
  it("换到快机上没过线：离线还远（不到 75%）不红；到了 75% 又比改前慢 15% 以上，红", () => {
    expect(比前后(三(乘(快, 0.96)), 三(乘(快, 0.8)), 300).红).toBe(false);
    expect(比前后(三(乘(快, 1.3)), 三(乘(快, 0.5)), 300).红).toBe(true);
  });
  it("改后少了一页、一页都没有、数是 NaN、改前那版出错：都红", () => {
    const { 首页: _, ...少 } = 快; void _;
    expect(比前后(三(少), 三(快), 300).原因.join()).toContain("首页");
    expect(比前后(三({}), 三({}), 300).红).toBe(true);
    expect(比前后(三(快).map((r) => ({ ...r, single: {} })), 三(快), 300).红).toBe(true);
    expect(比前后(三(快).map((r) => ({ ...r, load: { ...r.load, all: {} } })), 三(快), 300).红).toBe(true);
    expect(比前后(三({ ...快, 首页: NaN }), 三(快), 300).红).toBe(true);
    expect(比前后(三(快), [次(快, 2), 次(快), 次(快)], 300).原因.join()).toContain("没法比");
  });
  it("批末比漂移：没超线也看，慢 20% 就红，一样快不红", () => {
    expect(比前后(三(乘(快, 1.2)), 三(快), 300, true).红).toBe(true);
    expect(比前后(三(快), 三(快), 300, true).红).toBe(false);
  });
  it("一次抽风不算：取中位数", () => {
    expect(比前后([次(乘(快, 1.6)), 次(乘(快, 3)), 次(乘(快, 1.6))], 三(乘(快, 1.6)), 300).红).toBe(false);
  });
  it("改后有出错、没压成、有页没量到、新页超线没得比：都红", () => {
    expect(比前后([次(快, 1), 次(快), 次(快)], 三(快), 300).红).toBe(true);
    expect(比前后([], 三(快), 300).红).toBe(true);
    expect(比前后([次(快), 次(快), 次({ 首页: 200 })], 三(快), 300).红).toBe(true);
    expect(比前后(三({ ...快, 新页: 500 }), 三(快), 300).红).toBe(true);
  });
  it("首屏 JS 超重、请求出错、没有结果：不转复判，直接红；只有页面超线才转", () => {
    expect(该复判({ ...次(快), firstJs: { 首页: { pass: true } } })).toBe(true);
    expect(该复判({ ...次(快), firstJs: { 首页: { pass: false } } })).toBe(false);
    expect(该复判(次(快, 2))).toBe(false);
    expect(该复判(null)).toBe(false);
  });

  describe("批末比漂移：只有 30 人那项红，两版再各压一遍", () => {
    // 单人不变，30 人整体是改前的几倍
    const 一遍 = (几倍: number, 单 = 1) => ({ 头: Array.from({ length: 3 }, () => 次(乘(快, 几倍), 0, 乘(快, 单))), 基: 三(快) });
    const 依次 = (...组: (ReturnType<typeof 一遍> | Error)[]) => {
      let 压了 = 0;
      return { 压: async () => { const x = 组[压了++]; if (x instanceof Error) throw x; return x; }, 几遍: () => 压了 };
    };
    const 判漂移 = async (...组: Parameters<typeof 依次>) => { const s = 依次(...组); const r = await 判(s.压, 300, true); return { r, 几遍: s.几遍() }; };

    it("一次 1.136 倍、一次 0.991 倍：判过，报告里两遍的数都在", async () => {
      const { r, 几遍 } = await 判漂移(一遍(1.136), 一遍(0.991));
      expect(几遍).toBe(2);
      expect(r.红).toBe(false);
      const md = 写报告(r, { mode: "A", 线: 300, 次: 3, 漂移: true });
      expect(md).toContain("比前后：过");
      expect(md).toContain("30 人 1.136 倍");
      expect(md).toContain("30 人 0.991 倍");
    });
    it("两次都 1.14 倍：判红", async () => {
      const { r, 几遍 } = await 判漂移(一遍(1.14), 一遍(1.14));
      expect(几遍).toBe(2);
      expect(r.红).toBe(true);
      expect(r.原因.join()).toContain("30 人 p50");
    });
    it("单人慢 10%：一次就红，不重压（30 人也红时一样）", async () => {
      for (const 组 of [一遍(1, 1.1), 一遍(1.14, 1.1)]) {
        const { r, 几遍 } = await 判漂移(组);
        expect(几遍).toBe(1);
        expect(r.红).toBe(true);
      }
    });
    it("某页单人打开也慢了：一次就红", async () => {
      const 组 = 一遍(1);
      组.头 = Array.from({ length: 3 }, () => 次({ ...快, 列表: 快.列表 * 1.3 }));
      expect((await 判漂移(组)).几遍).toBe(1);
    });
    it("重压那遍没压成：没结论，不当过", async () => {
      const { r } = await 判漂移(一遍(1.14), new Error("机器出错"));
      expect(r.红).toBe(true);
      expect(r.原因.join()).toContain("没有结论");
    });
    it("重压那遍有请求出错：红", async () => {
      const 错 = 一遍(1);
      错.头[0] = 次(快, 1);
      expect((await 判漂移(一遍(1.14), 错)).r.红).toBe(true);
    });
    it("第一遍就过、第一遍改后出错、不是比漂移：都只压一遍", async () => {
      expect((await 判漂移(一遍(1))).几遍).toBe(1);
      const 错 = 一遍(1.14);
      错.头[0] = 次(快, 1);
      expect((await 判漂移(错)).几遍).toBe(1);
      const s = 依次(一遍(1.6));
      expect((await 判(s.压, 300)).红).toBe(true);
      expect(s.几遍()).toBe(1);
    });
  });
});
