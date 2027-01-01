/**
 * 4.3 C 守卫：页面函数改读口径层之后，输出和「改前页面函数」逐项 0 差异。
 * 基线 = tests/fixtures/review-baseline/*（改前页面函数原样拷贝，ent/main 同一份算法）；对照 = 现行页面函数（import 的那一份）。
 * 数据：固定种子的伪随机（mulberry32），每族几百组；时钟注入（vi.setSystemTime），日期都按「基准时刻所在北京月 1 日 + N 天」推，不写死日历日期。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as 页统 from "@/packs/channels/lib/channel-stats";
import * as 页板 from "@/packs/channels/lib/channel-dash";
import { 线索节点of as 页线索节点, 线索转商机of as 页线索转商机 } from "@/packs/board/ui/overview/project-stats";
import { 项目漏斗of as 页漏斗 } from "@/packs/board/ui/overview/funnel";
import { 按id汇总 as 页按id, 签约总额 as 页签约总额 } from "@/packs/board/ui/overview/data";
import * as 基统 from "./fixtures/review-baseline/channel-stats";
import * as 基板 from "./fixtures/review-baseline/channel-dash";
import * as 基总 from "./fixtures/review-baseline/overview";
import { 加总一段 as 基加总一段 } from "./fixtures/review-baseline/overview-project-stats";
import { 加总一段 as 页加总一段 } from "@/packs/board/ui/overview/project-stats";
import * as 层 from "@/lib/review/metrics";
import { 项目起步阶段, 线索已转, 每项目取第一次 } from "@/lib/agent/report-run";
import { 沟通有效数 } from "@/packs/board/lib/review-tabs";
import { 排卡点分布, 排客户分布, 算回款, 回收条们, 按节点数 as 页按节点数 } from "@/lib/project/review-extras";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 历史分析来源, 补建创建人 } from "@/lib/project-core/system-created";
import { rateRows, sumRows } from "@/lib/report-query";
import { 字典of } from "@/lib/project-core/stage-dict";
import type { 统计用项目, 统计用投入, 统计用渠道 } from "@/packs/channels/lib/channel-stats";
import type { 看板项目, 看板投入, 看板渠道 } from "@/packs/channels/lib/channel-dash";

const 基 = Date.now(); // 模块加载时取一次，随后用注入时钟冻住；其余日期都按它推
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
// T-1521：两个转化率不算系统补建的。期望 = 基线拿「去掉补建的」那份算出来的率，个数和钱仍是基线拿全部项目算的
const 去补建 = <T extends { 补建?: boolean }>(ps: T[]) => ps.filter((p) => !p.补建);
function 换率<T extends { 线索转商机: unknown; 商机转订单: unknown }>(全: Record<string, T>, 去: Record<string, T>) {
  for (const id of Object.keys(全)) Object.assign(全[id], { 线索转商机: 去[id].线索转商机, 商机转订单: 去[id].商机转订单 });
}
/** 预警的期望：拿去掉补建的底数给基线算；只有名单上写的「线索」条数照数补建，排序也按它 */
type 基预警 = ReturnType<typeof 基板.低效预警>;
const 预警换线索 = (警: 基预警, 全: Record<string, { 线索: number }>): 基预警 =>
  警.map((w) => ({ ...w, 线索: 全[w.id].线索 })).sort((a, b) => b.线索 - a.线索);
// T-1533：线索→商机的分子改成分母那批线索里到过商机的（基线按进商机的时间数）。照项目单另数一遍，填进期望底数
type 看板底 = ReturnType<typeof 基板.算看板底数>;
function 补分子(底们: 看板底[], 项目们: 看板项目[], 今: Date, 区间?: Parameters<typeof 基板.看板各档>[1]) {
  for (const [期, 起, 止] of 基板.看板各档(今, 区间)) {
    for (const 底 of 底们) {
      for (const [id, 格] of Object.entries(底[期]!)) {
        const 到过 = 去补建(项目们).filter((p) => p.channelId === id && (p.起步 ?? "线索") === "线索"
          && p.createdAt.getTime() >= 起 && p.createdAt.getTime() <= 止 && 基板.商机时间(p) !== null);
        Object.assign(格, { 起转商机: 到过.length, 起有效转商机: 到过.filter((p) => p.判定 === "有效线索").length });
      }
    }
  }
}
/** 基线拿 起转商机 除两种分母：分母换成有效线索时，把有效的那个分子放进去 */
function 按分母换分子(子: { id: string }[], 底: Parameters<typeof 基板.算看板>[1], 分母?: "总线索" | "有效线索") {
  const 和 = (k: "线索" | "已判定") => 子.reduce((n, c) => n + (底[c.id]?.[k] ?? 0), 0);
  const 有效档 = 分母 ? 分母 === "有效线索" : 和("已判定") > 0 && 和("已判定") >= 和("线索") * 0.5;
  if (!有效档) return 底;
  return Object.fromEntries(Object.entries(底).map(([id, d]) => [id, { ...d, 起转商机: (d as { 起有效转商机?: number }).起有效转商机 ?? 0 }]));
}
/** 看板的期望：两个率、判够一半、预警都用去掉补建的底数，其余用全部 */
function 看板期望(子: 看板渠道[], 全: Parameters<typeof 基板.算看板>[1], 去: Parameters<typeof 基板.算看板>[1], 筛: boolean) {
  const 率 = 基板.算看板(子, 按分母换分子(子, 去), 筛);
  return { ...基板.算看板(子, 全, 筛), 转商机: 率.转商机, 转订单: 率.转订单, 预警: 预警换线索(率.预警, 全) };
}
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
        换率(旧, 基统.算渠道统计(渠道们, 去补建(项目们), 投入们, 今, 字典));
        expect(新, `渠道统计 种子${s}`).toStrictEqual(旧);
        const 列 = Object.values(新), 旧列 = Object.values(旧);
        expect(页统.合并统计(列), `合并统计 种子${s}`).toStrictEqual(基统.合并统计(旧列));
        expect(页统.合并统计([]), "合并空").toStrictEqual(基统.合并统计([]));
        expect(页统.产出比分布(列), `产出比分布 种子${s}`).toStrictEqual(基统.产出比分布(旧列));
        for (const x of 列) expect(页统.有效线索显示(x)).toBe(基统.有效线索显示(x));
      }
      expect(页统.算转化(项目们), `转化 种子${s}`).toStrictEqual(基统.算转化(去补建(项目们)));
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
        const 旧 = 基板.算分期统计(渠道们, 项目们, 投入们, 今, 字典of(true), 区间);
        const 去 = 基板.算分期统计(渠道们, 去补建(项目们), 投入们, 今, 字典of(true), 区间);
        for (const 期 of Object.keys(旧) as (keyof typeof 旧)[]) 换率(旧[期]!, 去[期]!);
        expect(页板.算分期统计(渠道们, 项目们, 投入们, 今, 字典of(true), 区间), `分期 种子${s}`).toStrictEqual(旧);
      }
    }
  });

  // 上面那条每个渠道多半不到 30 条，走不进预警；这里只放两个渠道、条数给够
  it.each([["有补建", true], ["没有补建：各数和改前逐项相等", false]] as const)("条数够看预警的看板，%s", (_名, 留补建) => {
    let 报过 = 0;
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(4000 + s);
      const 两个 = 渠道ids.slice(0, 2);
      const 全 = 造看板项目(造项目(g, g.整(120, 300), false), g, false).map((p) => ({ ...p, channelId: g.选(两个) }))
        // 第二个渠道大多停在线索，转化明显低一截，预警才走得到（T-1533 分子按同一批人数之后，两个渠道的随机数据转化率很接近）
        .map((p) => (p.channelId === 两个[1] && g.有(0.85) ? { ...p, phase: "线索", 节点们: [] } : p));
      const 项目们 = 留补建 ? 全 : 去补建(全);
      const 渠道们: 看板渠道[] = 两个.map((id) => ({ id, name: `渠道${id}`, attr: null, channelOwnerName: "甲" }));
      const 新底 = 页板.算看板底数(两个, 项目们, [], 今);
      const 旧底 = 基板.算看板底数(两个, 项目们, [], 今);
      const 去底 = 基板.算看板底数(两个, 去补建(项目们), [], 今);
      补分子([旧底, 去底], 项目们, 今);
      for (const 期 of ["本月", "本季", "全部"] as const) {
        const 新 = 页板.算看板(渠道们, 新底[期], false);
        expect(新, `种子${s} ${期}`).toStrictEqual(留补建 ? 看板期望(渠道们, 旧底[期], 去底[期], false) : 基板.算看板(渠道们, 按分母换分子(渠道们, 旧底[期]), false));
        报过 += 新.预警.length;
      }
    }
    expect(报过).toBeGreaterThan(0);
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
        const 去底 = 基板.算看板底数(渠道ids, 去补建(项目们), 投入们, 今, 区间, true);
        补分子([旧底, 去底], 项目们, 今, 区间);
        for (const 期 of Object.keys(旧底).filter((k) => k !== "市场判定开") as ("本月" | "本季" | "全部" | "自定义")[]) {
          for (const id of 渠道ids) {
            const 旧格 = 旧底[期]![id]!, 去格 = 去底[期]![id]!;
            const 差 = { 补建线索: 旧格.线索 - 去格.线索, 补建商机: 旧格.商机 - 去格.商机, 补建订单: 旧格.订单 - 去格.订单, 补建已判定: 旧格.已判定 - 去格.已判定, 补建有效: 旧格.有效 - 去格.有效 };
            Object.assign(旧格, { 起线索: 去格.起线索, 起有效: 去格.起有效 }, Object.fromEntries(Object.entries(差).filter(([, n]) => n > 0)));
          }
        }
        // T-1096 多出的「两边都列不出」条数：对照只比原有字段；新字段另算——只拿这些项目交给基线，它的商机 / 订单数就是该有的值
        const 原有 = structuredClone(新底);
        const 列不出底 = 基板.算看板底数(渠道ids, 项目们.filter((p) => p.名单 === null), 投入们, 今, 区间, true);
        for (const 期 of Object.keys(新底).filter((k) => k !== "市场判定开") as ("本月" | "本季" | "全部" | "自定义")[]) {
          for (const id of 渠道ids) {
            const 名 = 原有[期]![id]?.名单;
            if (!名) continue;
            expect(名.商机看不到 ?? 0, `商机看不到 种子${s} ${期} ${id}`).toBe(列不出底[期]![id]!.商机);
            expect(名.订单看不到 ?? 0, `订单看不到 种子${s} ${期} ${id}`).toBe(列不出底[期]![id]!.订单);
            delete 名.商机看不到;
            delete 名.订单看不到;
          }
        }
        expect(原有, `底数 种子${s}`).toStrictEqual(旧底);
        const 渠道们: 看板渠道[] = 渠道ids.map((id, i) => ({ id, name: `渠道${id}`, attr: g.选(["付费", "自然", null, i % 2 ? "付费" : "自然"]), channelOwnerName: g.选(["甲", "乙", "丙"]), ...(g.有(0.6) ? { 投入数: g.整(0, 3) } : {}) }));
        for (const 期 of Object.keys(新底).filter((k) => k !== "市场判定开") as ("本月" | "本季" | "全部" | "自定义")[]) {
          for (const 筛 of [false, true]) {
            const 子 = 渠道们.slice(0, g.整(0, 4));
            expect(页板.算看板(子, 新底[期]!, 筛), `看板 种子${s} ${期}`).toStrictEqual(看板期望(子, 旧底[期]!, 去底[期]!, 筛));
          }
          const f = 新底[期]!;
          const 全员 = { 有效率: g.选([null, 0.2, 0.5]), 转商机: g.选([null, 0.1, 0.4]) };
          for (const 分母 of ["总线索", "有效线索"] as const) {
            expect(页板.低效预警(渠道们, f, 全员, 分母)).toStrictEqual(预警换线索(基板.低效预警(渠道们, 按分母换分子(渠道们, 去底[期]!, 分母), 全员, 分母), 旧底[期]!));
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

/**
 * 后半批：个人 / 团队复盘页的指标（一段合计、留痕转化、赢单额、成交笔数、新建、问数据线索 / 签约、沟通、卡点、回款、客户分布、回收提醒、按节点数）。
 * 这些页面函数还没改读口径层，对照 = 现行页面原函数（加总一段 / report-run / review-tabs / review-extras）；加总一段另与改前基线再对一遍。
 * 数据同样是固定种子的伪随机，时钟 / 日期沿用上面注入的那一套。
 */
describe("后半批指标：口径层和页面原函数随机数据逐项一致", () => {
  const 人们 = ["u1", "u2", "u3"];
  const 节点们 = ["潜客培育", "线索验证", "痛点挖掘", "生产备货"];
  const 本位币们 = ["CNY", "USD"];

  function 造一段(g: ReturnType<typeof 种子>) {
    const 新全: 层.一段项目[] = Array.from({ length: g.整(0, 30) }, (_, i) => {
      const phase = g.选(阶段们) as string;
      return {
        id: `p${i}`, ownerId: g.选(人们), createdAt: 日(g.整(-30, 40)), phase, node: g.选(节点们),
        result: g.选(结局们) as string | null,
        ...(g.有(0.25) ? { pooledAt: 日(g.整(-10, 10)) } : {}),
        ...(g.有(0.12) ? { creatorId: 补建创建人 } : {}),
        ...(g.有(0.12) ? { source: 历史分析来源 } : {}),
        ...(g.有(0.7) ? { 起步阶段: g.选(阶段们) as string } : {}),
      };
    });
    // 页面 SQL 排掉补建 / 历史分析；只看某人时再排公海
    const 页取到 = (只看: boolean) => 新全.filter((p) => p.creatorId !== 补建创建人 && p.source !== 历史分析来源 && !(只看 && p.pooledAt));
    const 留痕们: 层.留痕[] = Array.from({ length: g.整(0, 25) }, () => {
      const 转商机 = g.有(0.5);
      return {
        projectId: g.选(新全.length ? 新全.map((p) => p.id) : ["p0"]), fromPhase: 转商机 ? "线索" : "商机", toPhase: 转商机 ? "商机" : "订单",
        at: 日(g.整(-5, 30)), ownerId: g.选(人们), ...(g.有(0.2) ? { 现结局: "异常状态" } : {}),
      };
    });
    const 结局们池 = ["成功交付", "交付结清", "线索流失", "丢单", "异常状态", null] as const;
    const 结局: 层.结局项目[] = Array.from({ length: g.整(0, 20) }, (_, i) => {
      const phase = g.选(阶段们) as string;
      return {
        id: `d${i}`, ownerId: g.选([...人们, ""]), phase, result: g.选(结局们池) as string | null, closedAt: 日(g.整(-5, 30)),
        amount: g.选([0, 100, 250.5, 33.33, 0.1]), currency: g.选(币们),
        ...(g.有(0.5) ? { contractAmount: g.选([null, 0, 180, 77.7]), contractCurrency: g.选([null, "CNY", "USD"]) } : {}),
        ...(g.有(0.25) ? { amountPending: true } : {}),
        ...(g.有(0.15) ? { source: "history-deal-no-contract" } : {}),
      };
    });
    return { 新全, 页取到, 留痕们, 结局 };
  }
  const 页变 = (留痕们: 层.留痕[]) => 留痕们.map((l) => ({ projectId: l.projectId, fromPhase: l.fromPhase, at: l.at, project: { ownerId: l.ownerId, result: l.现结局 } }));
  const 页排序 = (人: ReturnType<typeof 页加总一段>["人"]) => [...人.values()]
    .sort((a, b) => b.交付金额 - a.交付金额 || b.成功交付 - a.成功交付 || b.转订单 - a.转订单 || b.转商机 - a.转商机 || b.新建 - a.新建)
    .map(({ name: _n, ...r }) => r);

  it("一段合计 / 留痕转化数 / 赢单额 / 成交笔数 / 新建项目数：和现行 加总一段、改前基线逐项一致", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(6000 + s);
      const { 新全, 页取到, 留痕们, 结局 } = 造一段(g);
      const 本位币 = g.选(本位币们);
      for (const 只看 of [false, true]) {
        for (const 加总 of [页加总一段, 基加总一段]) {
          const 页 = 加总(页取到(只看), 页变(留痕们) as never, 结局 as never, 本位币, () => {});
          const 合 = 层.一段合计(新全, 留痕们, 结局, 本位币, 只看);
          expect({
            新建: 合.新建, 转商机: 合.转商机, 转订单: 合.转订单, 成功交付: 合.成功交付, 交付金额: 合.交付金额,
            线索流失: 合.线索流失, 丢单: 合.丢单, 异常状态: 合.异常状态,
            ...(合.交付金额待核 !== undefined ? { 交付金额待核: 合.交付金额待核 } : {}),
          }, `一段合计 种子${s}`).toEqual({ ...页.合计, ...(页.交付待核 > 0 ? { 交付金额待核: 页.交付待核 } : {}) });
          expect(合.成交, `成交 种子${s}`).toBe(页.成交了.size);
          expect(合.外币).toBe(页.外币);
          // 改前基线没有按人的待核单数（T-0879 才加），和它比时去掉这一格；和现行页面比照比
          const 层按人 = 加总 === 基加总一段 ? 合.按人.map(({ 交付金额待核: _待核, ...其余 }) => 其余) : 合.按人;
          expect(层按人, `按人 种子${s}`).toEqual(页排序(页.人));
          expect(合.线索转商机).toBe(基总.线索转商机of(页取到(只看)));
          expect(合.漏斗).toEqual(基总.项目漏斗of(页取到(只看)));
          expect(层.新建项目数(新全, 只看)).toBe(页.合计.新建);
        }
      }
      const 页 = 页加总一段(页取到(false), 页变(留痕们) as never, 结局 as never, 本位币, () => {});
      expect(层.留痕转化数(留痕们), `留痕转化 种子${s}`).toEqual({ 转商机: 页.合计.转商机, 转订单: 页.合计.转订单 });
      expect(层.赢单额(结局, 本位币), `赢单额 种子${s}`).toEqual({ 笔数: 页.合计.成功交付, 金额: 页.合计.交付金额, 外币: 页.外币, 待核: 页.交付待核 });
      // 页面：项目现在是异常状态（该项目任一条留痕带异常结局）的不算成交，转订单数照旧
      const 现异常 = new Set(留痕们.filter((l) => l.现结局 === "异常状态").map((l) => l.projectId));
      const 转订单们 = 留痕们.filter((l) => l.fromPhase === "商机" && l.toPhase === "订单" && !现异常.has(l.projectId)).map((l) => l.projectId);
      expect(层.成交笔数(转订单们, 结局.filter((p) => 是交付(p.result)).map((p) => p.id)), `成交笔数 种子${s}`).toBe(页.成交了.size);
    }
  });

  it("问数据线索 / 问数据签约：和 report-run 的 项目起步阶段 / 线索已转 / 每项目取第一次 + rateRows / sumRows 一致", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(7000 + s);
      const { 新全 } = 造一段(g);
      const q = 层.问数据线索(新全);
      const 日志 = (p: 层.一段项目) => (p.起步阶段 ? [{ toPhase: p.起步阶段, at: 日(-151) }, { toPhase: "订单", at: 日(183) }] : []);
      const 页们 = 新全.filter((p) => p.creatorId !== 补建创建人 && p.source !== 历史分析来源).filter((p) => 项目起步阶段(日志(p)) === "线索");
      expect(q.新增, `新增线索 种子${s}`).toBe(页们.length);
      expect(q.已转, `已转 种子${s}`).toBe(页们.filter((p) => 线索已转(p)).length);
      if (页们.length) expect(rateRows(页们.map((p) => ({ key: "全部", label: "全部", created: 1, converted: 线索已转(p) ? 1 : 0 })))[0].note).toBe(`${q.已转}/${q.新增}`);

      const 变 = Array.from({ length: g.整(0, 20) }, (_, i) => ({
        at: 日(g.整(0, 30) + i / 100),
        project: { id: `q${g.整(0, 8)}`, amount: g.选([0, 100.004, 250.5, 33.33, 0.1, 7]), currency: g.选(币们) },
      })).sort((a, b) => a.at.getTime() - b.at.getTime());
      const 不算 = new Set(变.filter(() => g.有(0.25)).map((l) => l.project.id));
      const 单们 = 每项目取第一次(变, (l) => l.project.id);
      const 页 = sumRows(单们.filter((l) => !不算.has(l.project.id)).map((l) => ({ key: l.project.currency, label: l.project.currency, value: l.project.amount, currency: l.project.currency })));
      const 签 = 层.问数据签约(变.map((l) => ({ projectId: l.project.id, amount: l.project.amount, currency: l.project.currency })), 不算);
      expect(签.笔数, `签约笔数 种子${s}`).toBe(单们.length);
      expect(签.按币.map((x) => ({ currency: x.币种, value: x.合计 })), `签约按币 种子${s}`).toEqual(页.map((r) => ({ currency: r.currency, value: r.value })));
    }
  });

  it("沟通条数 / 卡点分布 / 回款 / 客户分布 / 按节点数 / 回收提醒：和 review-tabs、review-extras 一致", () => {
    const 国们 = ["中国", " 中国 ", "日本", "美国", "德国", "法国", "英国", "印度", "巴西", "越南", "泰国", null, "", "  "];
    const 线们 = ["食饮", "服饰", null, "", "家居"];
    const 主体池 = ["客户", "内部", "", "  ", "供应商", "客户 "];
    const 状态池 = ["待接受", "处理中", "已解决", "未知状态"];
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(8000 + s);
      const 条 = Array.from({ length: g.整(0, 20) }, () => (g.有(0.3) ? { 无效: true } : {}));
      const 层沟 = 层.沟通条数(条);
      expect(沟通有效数({ 总数: 层沟.总数, 无效数: 层沟.无效 }), `沟通 种子${s}`).toEqual(层沟);

      const 主体 = Array.from({ length: g.整(0, 8) }, () => ({ obstacle: g.选(主体池), _count: { _all: g.整(0, 9) } }));
      const 状态 = Array.from({ length: g.整(0, 5) }, () => ({ status: g.选(状态池), _count: { _all: g.整(0, 9) } }));
      expect(层.卡点分布(主体, 状态), `卡点 种子${s}`).toEqual(排卡点分布(主体, 状态));

      const 钱 = Array.from({ length: g.整(0, 12) }, () => ({
        contractAmount: g.选([null, 0, 100, 50.5, 300]), contractCurrency: g.选([null, "CNY", "USD"]),
        ...(g.有(0.5) ? { currency: g.选(["CNY", "USD", null]) } : {}),
        result: g.选([null, null, "丢单", "线索流失", "成功交付"]) as string | null,
        entPayments: Array.from({ length: g.整(0, 3) }, () => ({ currency: g.选(币们), amount: g.选([0, 10, 33.3, 120]) })),
      }));
      const 本币 = g.选(本位币们);
      expect(层.回款(钱, 本币), `回款 种子${s}`).toEqual(算回款(钱, 本币));

      const 国 = Array.from({ length: g.整(0, 14) }, () => ({ addrCountry: g.选(国们), _count: { _all: g.整(0, 9) } }));
      const 线 = Array.from({ length: g.整(0, 6) }, () => ({ bizLine: g.选(线们), _count: { _all: g.整(0, 9) } }));
      expect(层.客户分布(国, 线), `客户分布 种子${s}`).toEqual(排客户分布(国, 线));

      const 项 = Array.from({ length: g.整(0, 20) }, () => ({ node: g.选([...企业版字典.节点们.线索, ...企业版字典.节点们.商机, "未知节点"]) }));
      const 层数 = 层.按节点数(项, 企业版字典), 页数 = 页按节点数(项, 企业版字典);
      expect([...层数.entries()], `按节点数 种子${s}`).toEqual([...页数.entries()]);
      const 规则 = g.有(0.2) ? 默认组织规则 : { ...默认组织规则, 超时回收: { 开: g.有(0.8), 起算日: null, 节点天数: g.有(0.5) ? { 线索验证: g.整(1, 30) } : {} } };
      expect(层.回收提醒(规则 as typeof 默认组织规则, 企业版字典, 层数), `回收提醒 种子${s}`).toEqual(回收条们(规则 as typeof 默认组织规则, 企业版字典, 页数));
    }
  });

  it("合同签约额 / 按维汇总：和 data.ts 页面函数一致（含空输入）", () => {
    for (let s = 1; s <= 轮数; s++) {
      const g = 种子(9000 + s);
      const 笔们 = Array.from({ length: g.整(0, 20) }, () => ({ amount: g.选([0, 100, 250.5, 33.33, 0.1]), 维: g.有(0.2) ? null : { id: g.选(["u1", "u2"]), name: g.选(["同名", "甲"]) } }));
      expect(层.合同签约额(笔们), `签约额 种子${s}`).toEqual({ 笔数: 页签约总额(笔们).count, 金额: 页签约总额(笔们).amount });
      expect(层.按维汇总(笔们, "无"), `按维汇总 种子${s}`).toEqual(页按id(笔们, (c) => c.维, "无"));
    }
    expect(层.合同签约额([])).toEqual({ 笔数: 0, 金额: 0 });
  });
});
