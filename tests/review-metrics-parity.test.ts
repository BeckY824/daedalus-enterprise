/**
 * 4.3 C 守卫：页面函数改读口径层之后，输出和「改前页面函数」逐项 0 差异。
 * 基线 = tests/fixtures/review-baseline/*（改前页面函数原样拷贝，ent/main 同一份算法）；对照 = 现行页面函数（import 的那一份）。
 * 数据：固定种子的伪随机（mulberry32），每族几百组；时钟注入（vi.setSystemTime），日期都按「基准时刻所在北京月 1 日 + N 天」推，不写死日历日期。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as 页统 from "@/lib/enterprise/channel-stats";
import * as 页板 from "@/lib/enterprise/channel-dash";
import { 线索节点of as 页线索节点, 线索转商机of as 页线索转商机 } from "@/app/(app)/overview/project-stats";
import { 项目漏斗of as 页漏斗 } from "@/app/(app)/overview/funnel";
import { 按id汇总 as 页按id, 签约总额 as 页签约总额 } from "@/app/(app)/overview/data";
import * as 基统 from "./fixtures/review-baseline/channel-stats";
import * as 基板 from "./fixtures/review-baseline/channel-dash";
import * as 基总 from "./fixtures/review-baseline/overview";
import { 字典of } from "@/lib/project/stage-dict";
import type { 统计用项目, 统计用投入, 统计用渠道 } from "@/lib/enterprise/channel-stats";
import type { 看板项目, 看板投入, 看板渠道 } from "@/lib/enterprise/channel-dash";

const 基 = Date.now();
const 八时 = 8 * 3600_000;
const 月初 = (() => { const d = new Date(基 + 八时); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 八时; })();
const 日 = (n: number) => new Date(月初 + n * 86400_000);
const 今 = 日(14);
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基); });
afterAll(() => { vi.useRealTimers(); });

function 种子(s: number) {
  let a = s >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const 选 = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const 整 = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  return { r, 选, 整, 有 };
  function 有(p: number) { return r() < p; }
}

const 阶段们 = ["线索", "商机", "订单"] as const;
const 结局们 = [null, null, null, "线索流失", "丢单", "异常状态", "交付结清", "成功交付"] as const;
const 判定们 = [null, "有效线索", "无效线索", "初验无效", "暂未判定"] as const;
const 币们 = ["CNY", "CNY", "USD", "EUR"] as const;
const 渠道ids = ["c1", "c2", "c3", "c4"];

function 造渠道(g: ReturnType<typeof 种子>): 统计用渠道[] {
  return 渠道ids.map((id) => ({ id, createdAt: 日(g.整(-200, 10)), endDate: g.有(0.3) ? 日(g.整(-5, 60)) : null }));
}
function 造项目(g: ReturnType<typeof 种子>, n: number, 带名单: boolean): 统计用项目[] {
  return Array.from({ length: n }, () => {
    const phase = g.选(阶段们);
    const 节点们 = Array.from({ length: g.整(0, 3) }, () => ({ toPhase: g.选(阶段们) as string, at: 日(g.整(-120, 40)) }));
    const 在列表 = g.有(0.6);
    return {
      channelId: g.选([...渠道ids, null]),
      phase,
      result: g.选(结局们),
      amount: g.选([0, 100, 250.5, 1000, 33.33, 0.1]),
      currency: g.选(币们),
      ...(g.有(0.2) ? { amountPending: true } : {}),
      判定: g.选(判定们),
      ...(g.有(0.9) ? { createdAt: 日(g.整(-150, 40)) } : {}),
      ...(g.有(0.15) ? { 补建: true } : {}),
      ...(g.有(0.1) ? { 待认领: true } : {}),
      ...(g.有(0.7) ? { 起步阶段: g.选(阶段们) as string } : {}),
      ...(g.有(0.6) ? { 到过阶段们: Array.from({ length: g.整(0, 3) }, () => g.选(阶段们) as string) } : {}),
      ...(g.有(0.7) ? { 节点们 } : {}),
      ...(带名单 ? { 在列表, 在公海: !在列表 && g.有(0.5) } : {}),
    } as 统计用项目;
  });
}
function 造投入(g: ReturnType<typeof 种子>, n: number): 统计用投入[] {
  return Array.from({ length: n }, () => ({
    channelId: g.选(渠道ids),
    amount: g.选([0, 100, 300, 12.34, 0.1, 0.2]),
    currency: g.选(币们),
    ...(g.有(0.85) ? { date: 日(g.整(-120, 40)) } : {}),
    ...(g.有(0.6) ? { kind: g.选(["消耗", "充值", "", null]) as string | null } : {}),
  }));
}
function 造看板项目(ps: 统计用项目[], g: ReturnType<typeof 种子>, 带名单: boolean): 看板项目[] {
  return ps.filter((p) => p.channelId).map((p) => ({
    channelId: p.channelId, phase: p.phase, result: p.result, amount: p.amount, currency: p.currency,
    createdAt: p.createdAt ?? 日(g.整(-100, 30)),
    ...(p.补建 ? { 补建: true } : {}),
    判定: p.判定 ?? null,
    ...(g.有(0.5) ? { 市场判: g.选(["合格", "不合格", null] as const) } : {}),
    ...(p.起步阶段 ? { 起步: p.起步阶段 } : {}),
    节点们: p.节点们 ?? [],
    ...(带名单 ? { 名单: g.选(["列表", "公海", null] as const) } : {}),
  }));
}

const 轮数 = 150;
const 区间们 = [null, { from: 日(-20), to: 日(8) }, { from: 日(0), to: 日(29) }] as const;

describe("渠道页（channel-stats / channel-dash）改前改后 0 差异", () => {
  it("列表统计、合并、产出比分布、转化、小函数：随机数据逐项一致（两套阶段字典）", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(1000 + s);
      const 渠道们 = 造渠道(g), 带名单 = g.有(0.5);
      const 项目们 = 造项目(g, g.整(0, 40), 带名单), 投入们 = 造投入(g, g.整(0, 15));
      for (const 字典 of [字典of(true), 字典of(false)]) {
        const 新 = 页统.算渠道统计(渠道们, 项目们, 投入们, 今, 字典);
        const 旧 = 基统.算渠道统计(渠道们, 项目们, 投入们, 今, 字典);
        expect(新, `渠道统计 种子${s}`).toStrictEqual(旧);
        const 列 = Object.values(新), 旧列 = Object.values(旧);
        expect(页统.合并统计(列), `合并统计 种子${s}`).toStrictEqual(基统.合并统计(旧列));
        expect(页统.合并统计([]), "合并空").toStrictEqual(基统.合并统计([]));
        expect(页统.产出比分布(列), `产出比分布 种子${s}`).toStrictEqual(基统.产出比分布(旧列));
        for (const x of 列) expect(页统.有效线索显示(x)).toBe(基统.有效线索显示(x));
      }
      expect(页统.算转化(项目们), `转化 种子${s}`).toStrictEqual(基统.算转化(项目们));
      for (const p of 项目们) {
        expect(页统.最远阶段(p)).toBe(基统.最远阶段(p));
        expect(页统.算成交(p)).toBe(基统.算成交(p));
        expect(页统.是有效线索(p)).toBe(基统.是有效线索(p));
        expect(页统.判定落定(p.判定)).toBe(基统.判定落定(p.判定));
      }
      expect(页统.合计(投入们)).toStrictEqual(基统.合计(投入们));
      expect(页统.消耗投入(投入们)).toStrictEqual(基统.消耗投入(投入们));
      expect(页统.成交待核数(项目们)).toStrictEqual(基统.成交待核数(项目们));
      for (const c of 渠道们) expect(页统.运营天数(c.createdAt, c.endDate, 今)).toBe(基统.运营天数(c.createdAt, c.endDate, 今));
      const a = g.整(0, 4000) / 7, b = g.整(0, 3);
      const 成 = 基统.合计(投入们.slice(0, b)), 投 = 基统.合计(投入们.slice(b, b + 2));
      expect(页统.算产出比(成, 投)).toStrictEqual(基统.算产出比(成, 投));
      void a;
    }
  });

  it("分期统计（本月 / 本季 / 全部 / 自定义）随机数据逐项一致", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(2000 + s);
      const 渠道们 = 造渠道(g), 带名单 = g.有(0.5);
      const 项目们 = 造项目(g, g.整(0, 40), 带名单), 投入们 = 造投入(g, g.整(0, 15));
      for (const 区间 of 区间们) {
        // 算分期统计 会改写 算渠道统计 的结果，两边各自用独立拷贝的输入
        expect(页板.算分期统计(渠道们, 项目们, 投入们, 今, 字典of(true), 区间), `分期 种子${s}`)
          .toStrictEqual(基板.算分期统计(渠道们, 项目们, 投入们, 今, 字典of(true), 区间));
      }
    }
  });

  it("看板底数、看板一屏、周期起点、商机 / 订单时间随机数据逐项一致", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(3000 + s);
      const 带名单 = g.有(0.5);
      const 项目们 = 造看板项目(造项目(g, g.整(0, 50), false), g, 带名单);
      const 投入们: 看板投入[] = 造投入(g, g.整(0, 15)).map((x) => ({ channelId: x.channelId, amount: x.amount, currency: x.currency, date: x.date ?? 日(g.整(-60, 30)), ...(x.kind !== undefined ? { kind: x.kind } : {}) }));
      for (const 区间 of 区间们) {
        const 新底 = 页板.算看板底数(渠道ids, 项目们, 投入们, 今, 区间, true);
        const 旧底 = 基板.算看板底数(渠道ids, 项目们, 投入们, 今, 区间, true);
        expect(新底, `底数 种子${s}`).toStrictEqual(旧底);
        const 渠道们: 看板渠道[] = 渠道ids.map((id, i) => ({ id, name: `渠道${id}`, attr: g.选(["付费", "自然", null, i % 2 ? "付费" : "自然"]), channelOwnerName: g.选(["甲", "乙", "丙"]), ...(g.有(0.6) ? { 投入数: g.整(0, 3) } : {}) }));
        for (const 期 of Object.keys(新底).filter((k) => k !== "市场判定开") as ("本月" | "本季" | "全部" | "自定义")[]) {
          for (const 筛 of [false, true]) {
            const 子 = 渠道们.slice(0, g.整(0, 4));
            expect(页板.算看板(子, 新底[期]!, 筛), `看板 种子${s} ${期}`).toStrictEqual(基板.算看板(子, 旧底[期]!, 筛));
          }
          const f = 新底[期]!;
          const 全员 = { 有效率: g.选([null, 0.2, 0.5]), 转商机: g.选([null, 0.1, 0.4]) };
          for (const 分母 of ["总线索", "有效线索"] as const) {
            expect(页板.低效预警(渠道们, f, 全员, 分母)).toStrictEqual(基板.低效预警(渠道们, f, 全员, 分母));
          }
          expect(页板.环形of(渠道们, f, false)).toStrictEqual(基板.环形of(渠道们, f, false));
        }
      }
      for (const 期 of ["本月", "本季", "全部"] as const) expect(页板.周期起点(期, 今)?.getTime()).toBe(基板.周期起点(期, 今)?.getTime());
      for (const p of 项目们) {
        expect(页板.商机时间(p)?.getTime()).toBe(基板.商机时间(p)?.getTime());
        expect(页板.订单时间(p)?.getTime()).toBe(基板.订单时间(p)?.getTime());
      }
      expect(页板.看板各档(今, 区间们[1])).toStrictEqual(基板.看板各档(今, 区间们[1]));
      for (const [a, b] of [[0, 0], [5, 10], [4, 10], [10, 10], [1, 100]]) expect(页板.判够(a, b)).toBe(基板.判够(a, b));
    }
  });

  it("空输入", () => {
    expect(页统.算渠道统计([], [], [], 今)).toStrictEqual(基统.算渠道统计([], [], [], 今));
    expect(页板.算看板底数([], [], [], 今, 区间们[1])).toStrictEqual(基板.算看板底数([], [], [], 今, 区间们[1]));
    expect(页板.算看板([], 页板.算看板底数([], [], [], 今).全部, false)).toStrictEqual(基板.算看板([], 基板.算看板底数([], [], [], 今).全部, false));
  });
});

describe("复盘数据页（project-stats / funnel / data）改前改后 0 差异", () => {
  const 节点们 = ["潜客培育", "方案沟通", "需求确认", "商机跟进", "签约", "未知节点"];
  it("线索节点、线索转商机、漏斗：随机分组行一致（两套字典，含后售 / 拆出 / n）", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(4000 + s);
      const rows = Array.from({ length: g.整(0, 40) }, () => ({
        phase: g.选(阶段们) as string,
        node: g.选(节点们),
        result: g.选(结局们) as string | null,
        ...(g.有(0.3) ? { pooledAt: 日(g.整(-30, 5)) } : {}),
        ...(g.有(0.3) ? { 判无效: true } : {}),
        ...(g.有(0.2) ? { 拆出: g.选(["项目合并", "重复线索"] as const) } : {}),
        ...(g.有(0.3) ? { n: g.整(0, 6) } : {}),
        ...(g.有(0.25) ? { 后售: true } : {}),
      }));
      for (const 字典 of [字典of(true), 字典of(false)]) {
        expect(页线索节点(rows, 字典), `线索节点 种子${s}`).toStrictEqual(基总.线索节点of(rows, 字典));
      }
      expect(页线索节点(rows)).toStrictEqual(基总.线索节点of(rows));
      expect(页线索转商机(rows)).toBe(基总.线索转商机of(rows));
      expect(页漏斗(rows), `漏斗 种子${s}`).toStrictEqual(基总.项目漏斗of(rows));
    }
    expect(页线索节点([])).toStrictEqual(基总.线索节点of([]));
    expect(页漏斗([])).toStrictEqual(基总.项目漏斗of([]));
  });

  it("按id汇总、签约总额：随机合同一致，空维度合成 __none__，不按姓名", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(5000 + s);
      const 笔们 = Array.from({ length: g.整(0, 30) }, (_, i) => ({
        amount: g.选([0, 100, 250.5, 33.33, 0.1, 999.99]),
        人: g.有(0.2) ? null : { id: g.选(["u1", "u2", "u3"]), name: g.选(["张三", "张三", "李四", `重名${i % 2}`]) },
      }));
      const pick = (c: (typeof 笔们)[number]) => c.人;
      expect(页按id(笔们, pick, "无归属"), `按id汇总 种子${s}`).toStrictEqual(基总.按id汇总(笔们, pick, "无归属"));
      expect(页签约总额(笔们)).toStrictEqual(基总.签约总额(笔们));
    }
    expect(页按id([], () => null, "无")).toStrictEqual(基总.按id汇总([], () => null, "无"));
    expect(页签约总额([])).toStrictEqual(基总.签约总额([]));
  });
});
