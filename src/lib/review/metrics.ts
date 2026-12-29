/**
 * 复盘指标口径（4.3 阶段 1）。纯函数：输入已经取好的记录，输出数。一个指标只在这里定义一次。
 *
 * 页面先不改调用。公式按 ent/main 现在的算法抄，数字必须和页面函数一致；对不上的同名指标各留函数，不捏成一个数（如 问数据签约 的加法同 sumRows，不复用 按币种合计）。
 * 个人 / 团队是同一套（「我的」只是先按负责人筛过，再把公海里的从「新建」拿掉）。渠道是另一套。
 * 渠道投入按 main（L4c 已合）：只加「消耗」，充值不进合计 / 产出比 / 看板投入；没标种类的老行当消耗（同 channel-stats.ts 消耗投入）。
 *
 * 取数（SQL、按人范围、历史分析留痕人）仍在各页的 *-db / page 里。这里不查库。
 *
 * 同步提醒：页面算法和这里目前是两份拷贝。改了页面口径（channel-stats / channel-dash / project-stats 加总一段 /
 * report-run 企业版按项目 / overview/data.ts / review-extras），要同步改这里，守卫（tests/review-metrics.test.ts）会报差。
 * 4.3 C 起页面直接 import 这一层（页面函数是这里函数的同名别名，守卫 tests/review-metrics-parity.test.ts 对照改前拷贝）。
 */
import { 排卡点分布, 不催回款 } from "@/lib/project/review-extras";
import { businessTimeZone } from "@/lib/business-clock";
import type { 币种合计, 转化, 渠道统计, 统计用投入, 统计用渠道, 统计用项目 } from "@/lib/enterprise/channel-stats";
import type { 看板, 看板区间, 看板投入, 看板底数, 看板渠道, 看板项目, 周期, 档, 渠道期数 } from "@/lib/enterprise/channel-dash";
import { 是历史未分店 } from "@/lib/enterprise/channel-main-core";
import { 本位币份, 待核算数, type 带别币金额 } from "@/lib/project/order-amount";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 本套位置 } from "@/lib/project/nodes";
import { 不算新建, 新建项目数 } from "./new-projects";
import { 去补建数, 转化分母 } from "./dash-no-backfill";
import { 节点超时天数, 超时回收在跑 } from "@/lib/project/timeout";
import {
  字典of, 是交付, 项目在阶段, 本套名, 后售培育名,
  type 阶段, type 阶段字典,
} from "@/lib/project/stage-dict";

const 分 = (x: number) => Math.round(x * 100) / 100;
const 个数 = (rows: readonly { n?: number }[]) => rows.reduce((s, p) => s + (p.n ?? 1), 0);

/** 按币种加（跳过 0、两位小数、大的在前）。同 channel-stats.ts 合计 */
export function 按币种合计(行: readonly { amount: number; currency: string; 别币?: readonly { 币种: string; 数: number }[] }[]): 币种合计[] {
  const m = new Map<string, number>();
  for (const r of 行) {
    const v = Number(r.amount) || 0;
    if (v !== 0) m.set(r.currency, (m.get(r.currency) ?? 0) + v);
    // 多合同开着：合同合计里别的币种各进各的合计（金额第二刀 G）；关着没有这一项
    for (const b of r.别币 ?? []) if (b.数 !== 0) m.set(b.币种, (m.get(b.币种) ?? 0) + b.数);
  }
  return [...m.entries()].map(([币种, 合]) => ({ 币种, 合计: 分(合) })).sort((a, b) => b.合计 - a.合计);
}

/** 只有明确标了「充值」才不进投入合计；没标、空串、老数据都当消耗（同 channel-stats.ts 消耗投入） */
export function 消耗投入<T extends { kind?: string | null }>(行: readonly T[]): T[] {
  return 行.filter((x) => x.kind !== "充值");
}

/**
 * 产出比 = 成交 ÷ 投入，两位小数。同 channel-stats.ts 算产出比：这个函数不看投入种类。
 * 调用方先过 消耗投入（去掉「充值」）再喂，同 channel-stats.ts。
 */
export function 产出比(成交: readonly 币种合计[], 投入: readonly 币种合计[]): { 产出比: number | null; 产出比说明: string | null } {
  const 投 = 投入.filter((x) => x.合计 !== 0);
  if (投.length === 0) return { 产出比: null, 产出比说明: "还没录投入" };
  if (投.length > 1) return { 产出比: null, 产出比说明: "投入有几种币种，不换汇，算不了" };
  const 币 = 投[0].币种;
  if (成交.some((x) => x.币种 !== 币)) return { 产出比: null, 产出比说明: `成交里有${币}以外的币种，不换汇，算不了` };
  const 成 = 成交.reduce((s, x) => s + x.合计, 0);
  return { 产出比: 分(成 / 投[0].合计), 产出比说明: null };
}

/** 订单阶段、结果不是异常状态，才进渠道累计成交。同 channel-stats.ts 算成交 */
export function 进累计成交(p: { phase: string; result: string | null }): boolean {
  return p.phase === "订单" && p.result !== "异常状态";
}

/** 线索验证判了「有效线索」。同 channel-stats.ts 是有效线索；没判、初验无效、判无效都不算 */
export function 是有效线索(p: { 判定?: string | null }): boolean {
  return p.判定 === "有效线索";
}

/** 落定的判定：有效线索、无效线索。同 channel-stats.ts 判定落定 */
export function 判定已落定(判定: string | null | undefined): boolean {
  return 判定 === "有效线索" || 判定 === "无效线索";
}

/** MQL 合格率（市场判定）= 判合格 ÷ 判过；判过 0 条 / 没给 → null。同 channel-stats.ts 市场合格率，看板、列表共用 */
export function 市场合格率(s: { 市场判过?: number; 市场判合格?: number } | undefined): number | null {
  const 过 = s?.市场判过 ?? 0;
  return 过 > 0 ? (s?.市场判合格 ?? 0) / 过 : null;
}

/** SQL 有效率（销售验证）= 判有效 ÷ 已判定；已判定 0 / 没给 → null。和看板「有效率」同一个除法（下面的 比），列表每行、主渠道合计共用（T-0098） */
export function SQL有效率(s: { 有效线索: number; 已判定: number } | undefined): number | null {
  return s ? 比(s.有效线索, s.已判定) : null;
}

/** 一条都没判过 → null（界面「—」）；判过 → 有效线索数，可以是 0。同 有效线索显示 */
export function 有效线索格(s: { 有效线索: number; 已判定: number } | undefined): number | null {
  return s && s.已判定 > 0 ? s.有效线索 : null;
}

const 一天 = 86_400_000;
const 第几天 = (d: Date) => Math.floor((d.getTime() + (businessTimeZone() ? 480 : -d.getTimezoneOffset()) * 60_000) / 一天);

/** 创建日到结束日的日历天，同一天 = 0。同 channel-stats.ts 运营天数 */
export function 运营天数(创建: Date, 结束: Date | null, 今天: Date): number {
  return Math.max(0, 第几天(结束 ?? 今天) - 第几天(创建));
}

const 阶段序: Record<string, number> = { 线索: 0, 商机: 1, 订单: 2 };
const 序 = (阶段: string | null | undefined) => 阶段序[阶段 ?? ""] ?? 0;

/** 眼下阶段和日志里到过的，取最远。同 channel-stats.ts 最远阶段 */
export function 最远阶段(p: { phase: string; 到过阶段们?: string[] }): number {
  return Math.max(序(p.phase), ...(p.到过阶段们 ?? []).map(序));
}

/**
 * 线索→商机 / 商机→订单。同 channel-stats.ts 算转化：
 * 补建的（老客户补的潜客培育，project/system-created.ts）两个率的分子分母都不进，同 X³、数据页按人（T-1521）；
 * 商机→订单的分子只数现在在订单的（划出订单的不算）；只数从「线索」起步的进线索→商机；导入时直接落在商机 / 订单的不进这一步的分母。
 */
export function 渠道转化(项目们: readonly Pick<统计用项目, "phase" | "起步阶段" | "到过阶段们" | "补建">[]): { 线索转商机: 转化; 商机转订单: 转化 } {
  const 比 = (分子: number, 分母: number): 转化 => ({ 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null });
  let 线索起 = 0, 线索到商机 = 0, 商机底 = 0, 商机到订单 = 0;
  for (const p of 项目们) {
    if (p.补建) continue;
    const 起 = 序(p.起步阶段 ?? "线索");
    const 远 = Math.max(最远阶段(p), 起);
    if (起 === 0) {
      线索起++;
      if (远 >= 1) 线索到商机++;
    }
    if (起 <= 1 && 远 >= 1) {
      商机底++;
      if (p.phase === "订单") 商机到订单++; // 现在在订单才算，和成交额同一口径（T-0219）
    }
  }
  return { 线索转商机: 比(线索到商机, 线索起), 商机转订单: 比(商机到订单, 商机底) };
}

/** 累计成交里待核的单数；0 不给这一项。同 成交待核数 */
function 成交待核(们: readonly { amountPending?: boolean }[]): { 累计成交待核?: number } {
  const n = 们.filter((p) => p.amountPending).length;
  return n > 0 ? { 累计成交待核: n } : {};
}

/**
 * 渠道列表「全部」那一排。同 channel-stats.ts 算渠道统计。
 * 待认领不进任何一格，只单列个数。金额用记录上的 amount / currency（取数时已经换成 合计金额）。
 * 投入：只加消耗（过 消耗投入），同 算渠道统计。
 */
export function 渠道列表数(
  渠道们: readonly 统计用渠道[],
  项目们: readonly 统计用项目[],
  投入们: readonly 统计用投入[],
  今天: Date = new Date(),
  字典: 阶段字典 = 字典of(true),
): Record<string, 渠道统计> {
  const 项目按渠道 = new Map<string, 统计用项目[]>();
  for (const p of 项目们) {
    if (!p.channelId) continue;
    (项目按渠道.get(p.channelId) ?? 项目按渠道.set(p.channelId, []).get(p.channelId)!).push(p);
  }
  const 投入按渠道 = new Map<string, 统计用投入[]>();
  for (const x of 消耗投入(投入们)) (投入按渠道.get(x.channelId) ?? 投入按渠道.set(x.channelId, []).get(x.channelId)!).push(x);
  const 带名单 = 项目们.some((p) => p.在列表 !== undefined);
  const 带市场判 = 项目们.some((p) => p.市场判 !== undefined);
  const 名单of = (们: 统计用项目[]) => ({ 列表: 们.filter((p) => p.在列表).length, 公海: 们.filter((p) => !p.在列表 && p.在公海).length });
  const out: Record<string, 渠道统计> = {};
  for (const c of 渠道们) {
    const 全项 = 项目按渠道.get(c.id) ?? [];
    const 项 = 全项.filter((p) => !p.待认领);
    const 待认领数 = 全项.length - 项.length;
    const 在 = (阶段: "线索" | "商机" | "订单") => 项.filter((p) => 项目在阶段(p, 阶段, 字典));
    const 线索 = 项.filter((p) => !p.result && 项目在阶段(p, "线索", 字典));
    const 已流失 = 项.filter((p) => !!p.result && 项目在阶段(p, "线索", 字典)).length;
    const 有效 = 项.filter(是有效线索);
    const 已判定 = 项.filter((p) => 判定已落定(p.判定)).length;
    // 市场判定（E-951）：开关开着时读库给每个项目 市场判（没判 = null）；关着一个都不给 → 不带这两个数、结果和原来一样
    const 市场 = 带市场判 ? { 市场判过: 项.filter((p) => p.市场判 === "合格" || p.市场判 === "不合格").length, 市场判合格: 项.filter((p) => p.市场判 === "合格").length } : {};
    const 商机 = 在("商机");
    const 订单 = 在("订单");
    const 成交的 = 项.filter(进累计成交);
    const 累计成交 = 按币种合计(成交的);
    const 当前投入 = 按币种合计(投入按渠道.get(c.id) ?? []);
    out[c.id] = {
      关联线索: 线索.length,
      已流失,
      有效线索: 有效.length,
      已判定,
      ...市场,
      关联商机: 商机.length,
      关联订单: 订单.length,
      关联项目: 项.length,
      ...(待认领数 > 0 ? { 待认领: 待认领数 } : {}),
      累计成交,
      ...成交待核(成交的),
      当前投入,
      ...产出比(累计成交, 当前投入),
      累计运营天数: 运营天数(c.createdAt, c.endDate, 今天),
      ...渠道转化(项),
      ...(带名单 ? { 名单: { 关联线索: 名单of(线索), 有效线索: 名单of(有效), 关联商机: 名单of(商机), 关联订单: 名单of(订单), 关联项目: 名单of(项) } } : {}),
    };
  }
  return out;
}

/** 同一主渠道下各子渠道并成一行。同 channel-stats.ts 合并统计：转化率按分子分母重算，不是把比例平均 */
export function 合并渠道数(统计们: readonly 渠道统计[]): 渠道统计 {
  const 加 = (k: "关联线索" | "已流失" | "有效线索" | "已判定" | "市场判过" | "市场判合格" | "关联商机" | "关联订单" | "关联项目") => 统计们.reduce((s, x) => s + (x[k] ?? 0), 0);
  const 并转化 = (k: "线索转商机" | "商机转订单"): 转化 => {
    const 分子 = 统计们.reduce((s, x) => s + x[k].分子, 0);
    const 分母 = 统计们.reduce((s, x) => s + x[k].分母, 0);
    return { 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null };
  };
  const 并钱 = (k: "累计成交" | "当前投入") => 按币种合计(统计们.flatMap((x) => x[k].map((y) => ({ amount: y.合计, currency: y.币种 }))));
  const 累计成交 = 并钱("累计成交");
  const 当前投入 = 并钱("当前投入");
  return {
    关联线索: 加("关联线索"),
    已流失: 加("已流失"),
    有效线索: 加("有效线索"),
    已判定: 加("已判定"),
    ...(统计们.some((x) => x.市场判过 !== undefined) ? { 市场判过: 加("市场判过"), 市场判合格: 加("市场判合格") } : {}),
    关联商机: 加("关联商机"),
    关联订单: 加("关联订单"),
    关联项目: 加("关联项目"),
    ...(统计们.some((x) => x.待认领) ? { 待认领: 统计们.reduce((s, x) => s + (x.待认领 ?? 0), 0) } : {}),
    累计成交,
    ...(统计们.some((x) => x.累计成交待核) ? { 累计成交待核: 统计们.reduce((s, x) => s + (x.累计成交待核 ?? 0), 0) } : {}),
    当前投入,
    ...产出比(累计成交, 当前投入),
    累计运营天数: 统计们.reduce((m, x) => Math.max(m, x.累计运营天数), 0),
    线索转商机: 并转化("线索转商机"),
    商机转订单: 并转化("商机转订单"),
  };
}

/** 一组渠道产出比的简单平均 / 最高 / 最低。同 产出比分布。算不了的不进 */
export function 产出比分布数(统计们: readonly { 产出比: number | null }[]): { 平均: number; 最高: number; 最低: number; 个数: number } | null {
  const 比 = 统计们.map((s) => s.产出比).filter((x): x is number => x !== null);
  if (比.length === 0) return null;
  return { 平均: 分(比.reduce((s, x) => s + x, 0) / 比.length), 最高: Math.max(...比), 最低: Math.min(...比), 个数: 比.length };
}

const 北京 = 480 * 60_000;

/** 本月 / 本季从北京时间当月、当季第一天零点起。同 channel-dash.ts 周期起点 */
export function 周期起点(周期: 周期, 今: Date): Date | null {
  if (周期 === "全部") return null;
  const 墙 = new Date(今.getTime() + 北京);
  const 月 = 周期 === "本月" ? 墙.getUTCMonth() : Math.floor(墙.getUTCMonth() / 3) * 3;
  return new Date(Date.UTC(墙.getUTCFullYear(), 月, 1) - 北京);
}

const 周期们 = ["本月", "本季", "全部"] as const;
const 自定义 = "自定义";

export function 看板各档(今: Date, 区间?: 看板区间 | null): [档, number, number][] {
  const 预设 = 周期们.map((期): [档, number, number] => [期, 周期起点(期, 今)?.getTime() ?? -Infinity, Infinity]);
  return 区间 ? [...预设, [自定义, 区间.from.getTime(), 区间.to.getTime()]] : 预设;
}

const 早 = (ts: Date[]) => (ts.length ? new Date(Math.min(...ts.map((t) => t.getTime()))) : null);

/** 头一回到商机（或直接到订单）。同 channel-dash.ts 商机时间 */
export function 商机时间(p: { phase: string; createdAt: Date; 节点们?: { toPhase: string; at: Date }[] }): Date | null {
  const t = 早((p.节点们 ?? []).filter((l) => l.toPhase === "商机" || l.toPhase === "订单").map((l) => l.at));
  return t ?? (p.phase === "商机" || p.phase === "订单" ? p.createdAt : null);
}

/** 头一回进订单；现在不在订单 = null（和成交额同一口径，T-0219：留存划转能划出订单）。填了签约日期就是它（188）。同 channel-dash.ts 订单时间 */
export function 订单时间(p: { phase: string; createdAt: Date; signDate?: Date | null; 节点们?: { toPhase: string; at: Date }[] }): Date | null {
  return p.phase !== "订单" ? null : p.signDate ?? 早((p.节点们 ?? []).filter((l) => l.toPhase === "订单").map((l) => l.at)) ?? p.createdAt;
}

type 分期统计 = Record<周期, Record<string, 渠道统计>> & { 自定义?: Record<string, 渠道统计> };

/**
 * 渠道列表跟看板时间段各算一份。同 channel-dash.ts 算分期统计。
 * 「全部」= 渠道列表数。别的档：关联项目按创建时间（补建不算新建），商机 / 订单 / 成交按到达时间，投入按投入日期。
 */
export function 渠道分期数(
  渠道们: readonly 统计用渠道[],
  项目们: readonly 统计用项目[],
  投入们: readonly 统计用投入[],
  今: Date = new Date(),
  字典: 阶段字典 = 字典of(true),
  区间?: 看板区间 | null,
): 分期统计 {
  const out = {} as 分期统计;
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    if (期 === "全部") {
      out[期] = 渠道列表数(渠道们, 项目们, 投入们, 今, 字典);
      continue;
    }
    const 在 = (t: Date | null | undefined) => t != null && t.getTime() >= 起 && t.getTime() <= 止;
    const 表 = 渠道列表数(渠道们, 项目们.filter((p) => !p.补建 && 在(p.createdAt)), 投入们.filter((x) => 在(x.date)), 今, 字典);
    const 到 = new Map<string, { 商机: 统计用项目[]; 订单: 统计用项目[] }>();
    for (const p of 项目们) {
      if (!p.channelId || !表[p.channelId] || !p.createdAt) continue;
      const 板 = { phase: p.phase, createdAt: p.createdAt, signDate: p.signDate ?? null, 节点们: p.节点们 ?? [] };
      const 格 = 到.get(p.channelId) ?? 到.set(p.channelId, { 商机: [], 订单: [] }).get(p.channelId)!;
      if (在(商机时间(板))) 格.商机.push(p);
      if (在(订单时间(板))) 格.订单.push(p);
    }
    for (const c of 渠道们) {
      const s = 表[c.id];
      const 格 = 到.get(c.id) ?? { 商机: [], 订单: [] };
      const 成交的 = 格.订单.filter(进累计成交);
      s.关联商机 = 格.商机.length;
      s.关联订单 = 格.订单.length;
      s.累计成交 = 按币种合计(成交的);
      delete s.累计成交待核;
      Object.assign(s, 成交待核(成交的));
      Object.assign(s, 产出比(s.累计成交, s.当前投入));
      if (s.名单) {
        const 名单of = (们: 统计用项目[]) => ({ 列表: 们.filter((p) => p.在列表).length, 公海: 们.filter((p) => !p.在列表 && p.在公海).length });
        s.名单.关联商机 = 名单of(格.商机);
        s.名单.关联订单 = 名单of(格.订单);
      }
    }
    out[期] = 表;
  }
  return out;
}

const 预警线索下限 = 30;
const 预警最多 = 3;
const 环最多 = 5;
const 比 = (a: number, b: number) => (b > 0 ? a / b : null);

function 空期(): 渠道期数 {
  return { 线索: 0, 已流失: 0, 关联线索: 0, 已转: 0, 已判定: 0, 有效: 0, 商机: 0, 订单: 0, 成交: [], 投入: [], 起线索: 0, 起有效: 0, 起转商机: 0, 起有效转商机: 0, 市场判过: 0, 市场判合格: 0 };
}

/**
 * 渠道看板每个渠道 × 每个周期的底数。同 channel-dash.ts 算看板底数。
 * 总线索 = 这段时间新建的项目（全部 = 关联项目，补建也算）。每一档的两个转化率都不算补建（T-1521）。投入按日期落入这一档，只加消耗。
 */
export function 看板底数(
  渠道ids: readonly string[],
  项目们: readonly 看板项目[],
  投入们: readonly 看板投入[],
  今: Date = new Date(),
  区间?: 看板区间 | null,
  市场判定开 = false,
): 看板底数 {
  const out = {} as 看板底数;
  if (市场判定开) out.市场判定开 = true;
  const 带名单 = 项目们.some((p) => p.名单 !== undefined);
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    const 在 = (t: Date | null) => t !== null && t.getTime() >= 起 && t.getTime() <= 止;
    const 表: Record<string, 渠道期数> = {};
    const 成交行 = new Map<string, 看板项目[]>();
    for (const id of 渠道ids) 表[id] = { ...空期(), ...(带名单 ? { 名单: { 列表: 0, 公海: 0, 商机公海: 0, 订单公海: 0 } } : {}) };
    for (const p of 项目们) {
      const 格 = p.channelId ? 表[p.channelId] : undefined;
      if (!格) continue;
      const 线索起步 = (p.起步 ?? "线索") === "线索";
      const 率不算 = !!p.补建; // 每一档都一样：个数、钱照数，只是不进两个转化率
      if ((期 === "全部" || !p.补建) && 在(p.createdAt)) {
        格.线索++;
        if (率不算) 格.补建线索 = (格.补建线索 ?? 0) + 1;
        if (p.result === "线索流失") 格.已流失 = (格.已流失 ?? 0) + 1;
        else if (!p.result && p.phase === "线索") 格.关联线索 = (格.关联线索 ?? 0) + 1;
        else 格.已转 = (格.已转 ?? 0) + 1;
        if (格.名单 && p.名单) 格.名单[p.名单]++;
        if (判定已落定(p.判定)) { 格.已判定++; if (率不算) 格.补建已判定 = (格.补建已判定 ?? 0) + 1; }
        if (p.判定 === "有效线索") { 格.有效++; if (率不算) 格.补建有效 = (格.补建有效 ?? 0) + 1; }
        if (p.市场判 === "合格" || p.市场判 === "不合格") {
          格.市场判过 = (格.市场判过 ?? 0) + 1;
          if (p.市场判 === "合格") 格.市场判合格 = (格.市场判合格 ?? 0) + 1;
        }
        if (线索起步 && !率不算) {
          // 分子和分母是同一批人（T-1533）：这一档新建的里到过商机的，什么时候到的不限
          const 到过 = 商机时间(p) !== null;
          格.起线索++;
          if (到过) 格.起转商机++;
          if (p.判定 === "有效线索") { 格.起有效++; if (到过) 格.起有效转商机++; }
        }
      }
      if (在(商机时间(p))) {
        格.商机++;
        if (格.名单 && p.名单 === "公海") 格.名单.商机公海++;
        // 两边都列不出的（null）记一笔：有它这一格的名单凑不齐，看板的数就不做成可点（T-1096）
        if (格.名单 && p.名单 === null) 格.名单.商机看不到 = (格.名单.商机看不到 ?? 0) + 1;
        if (率不算) 格.补建商机 = (格.补建商机 ?? 0) + 1;
      }
      const 进订单 = 订单时间(p);
      if (在(进订单)) {
        格.订单++;
        if (率不算) 格.补建订单 = (格.补建订单 ?? 0) + 1;
        if (格.名单 && p.名单 === "公海") 格.名单.订单公海++;
        if (格.名单 && p.名单 === null) 格.名单.订单看不到 = (格.名单.订单看不到 ?? 0) + 1;
        if (进累计成交(p)) 成交行.set(p.channelId!, [...(成交行.get(p.channelId!) ?? []), p]);
      }
    }
    for (const [id, 行] of 成交行) { 表[id].成交 = 按币种合计(行); const 待核 = 行.filter((p) => p.amountPending).length; if (待核) 表[id].成交待核 = 待核; }
    const 投入按渠道 = new Map<string, 看板投入[]>();
    for (const x of 消耗投入(投入们)) if (表[x.channelId] && 在(x.date)) 投入按渠道.set(x.channelId, [...(投入按渠道.get(x.channelId) ?? []), x]);
    for (const [id, 行] of 投入按渠道) 表[id].投入 = 按币种合计(行);
    out[期] = 表;
  }
  return out;
}

function 合币(份: 币种合计[][]): 币种合计[] {
  return 按币种合计(份.flat().map((x) => ({ amount: x.合计, currency: x.币种 })));
}

export function 环形(渠道们: readonly 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean): 看板["环"] {
  if (筛了负责人) return null;
  const 按 = new Set(渠道们.map((c) => c.attr || "未填属性")).size >= 2 ? "属性" : "负责人";
  const m = new Map<string, number>();
  for (const c of 渠道们) {
    const 名 = 按 === "属性" ? c.attr || "未填属性" : c.channelOwnerName;
    m.set(名, (m.get(名) ?? 0) + (底[c.id]?.线索 ?? 0));
  }
  const 段 = [...m.entries()].filter(([, 数]) => 数 > 0).map(([名, 数]) => ({ 名, 数 })).sort((a, b) => b.数 - a.数);
  if (段.length <= 环最多) return { 按, 段 };
  const 其他 = 段.slice(环最多 - 1).reduce((s, x) => s + x.数, 0);
  return { 按, 段: [...段.slice(0, 环最多 - 1), { 名: "其他", 数: 其他 }] };
}

export function 低效预警(
  渠道们: readonly 看板渠道[],
  底: Record<string, 渠道期数>,
  全员: { 有效率: number | null; 转商机: number | null },
  分母: "总线索" | "有效线索",
): 看板["预警"] {
  const out: 看板["预警"] = [];
  for (const c of 渠道们) {
    const d = 底[c.id] ?? 空期();
    const 真 = 去补建数([d]);
    if (真.线索 < 预警线索下限) continue; // 门槛和有效率都不算系统补建的：40 条补建加 1 条真的不该报 0%（T-1521）
    const 有效率 = 比(真.有效, 真.已判定);
    const 转 = 分母 === "有效线索" ? 比(d.起有效转商机, d.起有效) : 比(d.起转商机, d.起线索);
    const 零 = 转 === 0;
    const 转低 = 零 || (全员.转商机 !== null && 转 !== null && 转 < 全员.转商机 / 2);
    const 效低 = 全员.有效率 !== null && 有效率 !== null && 有效率 < 全员.有效率 / 2;
    const 项 = 零
      ? [{ 指标: "转化", 值: "0%" }, ...(效低 ? [{ 指标: "有效率", 值: "低" }] : [])]
      : 转低 && 效低 ? [{ 指标: "有效率/转化", 值: "双低" }]
      : 转低 ? [{ 指标: "转化", 值: "低" }]
      : 效低 ? [{ 指标: "有效率", 值: "低" }]
      : [];
    if (项.length) out.push({ id: c.id, name: c.name, 线索: d.线索, 项 });
  }
  return out.sort((a, b) => b.线索 - a.线索).slice(0, 预警最多);
}

/**
 * 低效预警专用的一份（E-1239 / E-1243）：「历史（未分店）」子渠道不进名单、也不进「全员平均」，别的都不动。
 * 子渠道视图：渠道们里按名字剔；主渠道视图：底要给「并之前已剔历史子渠道」的那份（按主渠道算看板 出的 预警底），主渠道名本身不带子渠道，这里的剔除是空操作。
 * 全是历史渠道 → 全员两项 null、名单空，不除零
 */
function 预警一份(渠道们: readonly 看板渠道[], 底: Record<string, 渠道期数>): 看板["预警"] {
  const 在 = 渠道们.filter((c) => !是历史未分店(c.name));
  const 期 = 在.map((c) => 底[c.id] ?? 空期());
  const 加 = (k: "起有效" | "起线索" | "起转商机" | "起有效转商机") => 期.reduce((s, d) => s + (d[k] ?? 0), 0);
  const 真 = 去补建数(期);
  const 分母 = 转化分母(真);
  return 低效预警(在, 底, { 有效率: 比(真.有效, 真.已判定), 转商机: 分母 === "有效线索" ? 比(加("起有效转商机"), 加("起有效")) : 比(加("起转商机"), 加("起线索")) }, 分母);
}

/** 看板这一屏。同 channel-dash.ts 算看板。线索→商机的分母：已判定够一半（两边都不算补建）改用有效线索，否则用从线索起步的总线索 */
export function 看板一屏(渠道们: readonly 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean, 预警底?: Record<string, 渠道期数>): 看板 {
  const 期 = 渠道们.map((c) => 底[c.id] ?? 空期());
  const 加 = (k: "线索" | "已流失" | "关联线索" | "已转" | "已判定" | "有效" | "商机" | "订单" | "起线索" | "起有效" | "起转商机" | "起有效转商机" | "市场判过" | "市场判合格" | "补建商机" | "补建订单") => 期.reduce((s, d) => s + (d[k] ?? 0), 0);
  const 线索 = 加("线索"), 已流失 = 加("已流失"), 已判定数 = 加("已判定"), 有效 = 加("有效"), 商机 = 加("商机"), 订单 = 加("订单");
  const 成交 = 合币(期.map((d) => d.成交)), 成交待核 = 期.reduce((s, d) => s + (d.成交待核 ?? 0), 0);
  const 投入 = 合币(期.map((d) => d.投入));
  const 有效率 = 比(有效, 已判定数);
  const 分母 = 转化分母(去补建数(期));
  const 转商机 = 分母 === "有效线索" ? 比(加("起有效转商机"), 加("起有效")) : 比(加("起转商机"), 加("起线索"));
  const 未录 = 渠道们.filter((c) => !c.投入数);
  const 带名单 = 期.some((d) => d.名单);
  const 名加 = (k: "列表" | "公海" | "商机公海" | "订单公海") => 期.reduce((s, d) => s + (d.名单?.[k] ?? 0), 0);
  return {
    渠道数: 渠道们.length,
    线索, 已流失, 关联线索: 加("关联线索"), 已转: 加("已转"), 已判定: 已判定数, 有效, 商机, 订单, 成交, ...(成交待核 ? { 成交待核 } : {}), 投入,
    有效率,
    市场合格: 加("市场判合格"), 市场判过: 加("市场判过"), 市场合格率: 市场合格率({ 市场判过: 加("市场判过"), 市场判合格: 加("市场判合格") }),
    转商机: { 比例: 转商机, 分母 },
    转订单: 比(订单 - 加("补建订单"), 商机 - 加("补建商机")),
    ...产出比(成交, 投入),
    环: 环形(渠道们, 底, 筛了负责人),
    预警: 预警一份(渠道们, 预警底 ?? 底),
    榜: 渠道们
      .map((c) => {
        const 名 = 底[c.id]?.名单;
        return { id: c.id, name: c.name, 线索: 底[c.id]?.线索 ?? 0, ...(名 ? { 名单: { 列表: 名.列表, 公海: 名.公海 } } : {}) };
      })
      .filter((x) => x.线索 > 0)
      .sort((a, b) => b.线索 - a.线索),
    未录投入: 未录.length,
    首个未录: 未录[0]?.id ?? null,
    ...(带名单 ? { 公海: { 线索: 名加("公海"), 商机: 名加("商机公海"), 订单: 名加("订单公海") } } : {}),
  };
}

/* ───────── 个人 / 团队（复盘数据页，按项目）───────── */

export { 不算新建, 新建项目数 };

/** ownerId：转商机 = 项目「现在」的负责人；转订单 = 签约归谁（sign-owner.ts，T-1487）。都不是留痕当时的操作人（userId），调用方别传成 userId */
export type 留痕 = { projectId: string; fromPhase: string; toPhase: string; at: Date; ownerId: string; 现结局?: string | null; /** 项目现在在哪个阶段（T-0219）：划出订单的不再算转订单；不给 = 调用方已按 订单落段 筛过 */ 现阶段?: string };

/**
 * 一段时间里的转商机 / 转订单：节点留痕从线索进商机、从商机进订单，一个项目一次。
 * 同 project-stats.ts 项目一段 423-432。留痕本身要先按页面 SQL 筛过（不含历史分析留痕人、不含历史分析项目；只看某人时不含公海）。
 */
export function 留痕转化数(留痕们: readonly Pick<留痕, "projectId" | "fromPhase" | "toPhase" | "现阶段">[]): { 转商机: number; 转订单: number } {
  const 数过 = new Set<string>();
  for (const l of 留痕们) {
    if (l.fromPhase !== "线索" && l.fromPhase !== "商机") continue;
    if (l.fromPhase === "线索" && l.toPhase !== "商机") continue;
    if (l.fromPhase === "商机" && (l.toPhase !== "订单" || (l.现阶段 ?? "订单") !== "订单")) continue;
    数过.add(`${l.fromPhase === "线索" ? "转商机" : "转订单"}:${l.projectId}`);
  }
  let 转商机 = 0, 转订单 = 0;
  for (const k of 数过) if (k.startsWith("转商机")) 转商机++; else 转订单++;
  return { 转商机, 转订单 };
}

export type 结局项目 = 带别币金额 & { id: string; ownerId: string; result: string | null; closedAt: Date | null; amountPending?: boolean };

/**
 * 赢单额 = 这一段结束、结局是成功交付 / 交付结清的，只合本位币。同项目一段的交付金额。
 * 外币只计笔数，不折算。待核只数本位币里标了 amountPending 的。
 */
export function 赢单额(结们: readonly 结局项目[], 本位币: string): { 笔数: number; 金额: number; 外币: number; 待核: number } {
  let 笔数 = 0, 金额 = 0, 外币 = 0, 待核 = 0;
  for (const p of 结们) {
    if (!是交付(p.result)) continue;
    笔数++;
    const 钱 = 本位币份(p, 本位币);
    金额 += 钱.数;
    if (钱.有本位 && 待核算数(p)) 待核++;
    if (钱.有外币) 外币++;
  }
  return { 笔数, 金额, 外币, 待核 };
}

/** 成交笔数：这段里转了订单，或成功交付结束的，一个项目只数一次。同项目一段的「成交」 */
export function 成交笔数(转订单项目: readonly string[], 交付项目: readonly string[]): number {
  return new Set([...转订单项目, ...交付项目]).size;
}

/**
 * 现状转商机：这批项目里现在阶段不是线索、结局不是线索流失的个数（分组行用 n）。
 * 同 project-stats.ts 线索转商机of。和渠道「线索→商机」、和一段里的留痕转商机不是同一个数。
 */
export function 现状转商机数(rows: readonly { phase: string; result: string | null; n?: number }[]): number {
  return 个数(rows.filter((p) => p.phase !== "线索" && p.result !== "线索流失"));
}

export type 漏斗格 = { 段: "线索" | "商机" | "订单" | "交付"; count: number; 转化率: number | null };

/** 全周期漏斗。同 overview/funnel.ts 项目漏斗of：线索 = 这批全部，往下看走到哪一段 */
export function 漏斗(rows: readonly { phase: string; result: string | null; n?: number }[]): 漏斗格[] {
  const 段们 = ["线索", "商机", "订单", "交付"] as const;
  const 数 = [
    个数(rows),
    个数(rows.filter((p) => p.phase === "商机" || p.phase === "订单")),
    个数(rows.filter((p) => p.phase === "订单")),
    个数(rows.filter((p) => 是交付(p.result))),
  ];
  return 段们.map((段, i) => ({ 段, count: 数[i], 转化率: i === 0 || 数[i - 1] === 0 ? null : 数[i] / 数[i - 1] }));
}

export type 线索瀑布行 = { phase: string; node: string; result: string | null; pooledAt?: Date | null; 判无效?: boolean; 拆出?: "项目合并" | "重复线索"; n?: number; 后售?: boolean };
export type 线索瀑布格 = { node: string; count: number; 流失: number; 判无效: number; 项目合并: number; 重复线索: number; 退回公海: number };

function 统计节点们(phase: 阶段, 字典: 阶段字典): string[] {
  const 们 = [...字典.节点们[phase]];
  const i = phase === "线索" ? 们.indexOf("潜客培育") : -1;
  if (i >= 0) 们.splice(i + 1, 0, 后售培育名);
  return 们;
}

/** 线索瀑布。同 project-stats.ts 线索节点of。后售培育从潜客培育拆出去；没走到的节点也摆 0 */
export function 线索瀑布(rows: readonly 线索瀑布行[], 字典: 阶段字典 = 字典of(true)): 线索瀑布格[] {
  const 在线索 = rows.filter((p) => p.phase === "线索").map((p) => (p.后售 && p.phase === "线索" ? { ...本套位置(p, 字典), node: 后售培育名 } : 本套位置(p, 字典)));
  return 统计节点们("线索", 字典).map((node) => {
    const 这里 = 在线索.filter((p) => p.node === node);
    const 死了 = 这里.filter((p) => p.result === "线索流失");
    return {
      node,
      count: 个数(这里.filter((p) => !p.result && !p.pooledAt)),
      流失: 个数(死了.filter((p) => !p.拆出 && !p.判无效)),
      判无效: 个数(死了.filter((p) => !p.拆出 && p.判无效)),
      项目合并: 个数(死了.filter((p) => p.拆出 === "项目合并")),
      重复线索: 个数(死了.filter((p) => p.拆出 === "重复线索")),
      退回公海: 个数(这里.filter((p) => !p.result && p.pooledAt)),
    };
  });
}

export type 一段项目 = {
  id: string;
  ownerId: string;
  createdAt: Date;
  phase: string;
  node: string;
  result: string | null;
  pooledAt?: Date | null;
  n?: number;
  creatorId?: string | null;
  importBatch?: string | null;
  source?: string | null;
  /** 建项目那条日志的 toPhase；没有当线索。问数据新增线索用，一段「新建」不用 */
  起步阶段?: string | null;
};

export type 人行 = { id: string; 新建: number; 转商机: number; 转订单: number; 成功交付: number; 交付金额: number; 没成: number; /** 交付金额里待核的单数；没有 = 不给 */ 交付金额待核?: number };

export type 一段结果 = {
  新建: number;
  转商机: number;
  转订单: number;
  成功交付: number;
  交付金额: number;
  线索流失: number;
  丢单: number;
  异常状态: number;
  交付金额待核?: number;
  成交: number;
  外币: number;
  线索转商机: number;
  漏斗: 漏斗格[];
  按人: 人行[];
};

/**
 * 个人 / 团队「本月 / 本年」合计。同 project-stats.ts 项目一段 内存里加总的那一段（不含走势图空刻度、不含库里起名）。
 * 留痕、结局由调用方按页面的时间段和负责人条件给好。新建从 新全 里现算。
 */
export function 一段合计(新全: readonly 一段项目[], 留痕们: readonly 留痕[], 结局们: readonly 结局项目[], 本位币: string, 只看某人: boolean): 一段结果 {
  const 新 = 新全.filter((p) => !不算新建(p) && !(只看某人 && p.pooledAt));
  const 人 = new Map<string, 人行>();
  const 行 = (id: string) => {
    const r = 人.get(id) ?? { id, 新建: 0, 转商机: 0, 转订单: 0, 成功交付: 0, 交付金额: 0, 没成: 0 };
    if (id) 人.set(id, r);
    return r;
  };
  for (const p of 新) 行(p.ownerId).新建++;
  const 数过 = new Set<string>();
  for (const l of 留痕们) {
    if (l.fromPhase !== "线索" && l.fromPhase !== "商机") continue;
    const 是商机 = l.fromPhase === "线索" && l.toPhase === "商机";
    const 是订单 = l.fromPhase === "商机" && l.toPhase === "订单" && (l.现阶段 ?? "订单") === "订单";
    if (!是商机 && !是订单) continue;
    const k = 是商机 ? "转商机" : "转订单";
    if (数过.has(`${k}:${l.projectId}`)) continue;
    数过.add(`${k}:${l.projectId}`);
    行(l.ownerId)[k]++;
  }
  const 合计 = { 新建: 新.length, 转商机: 0, 转订单: 0, 成功交付: 0, 交付金额: 0, 线索流失: 0, 丢单: 0, 异常状态: 0 };
  for (const k of 数过) 合计[k.startsWith("转商机") ? "转商机" : "转订单"]++;
  let 外币 = 0, 交付待核 = 0;
  for (const p of 结局们) {
    const r = 是交付(p.result) ? "成功交付" as const : p.result;
    if (r !== "成功交付" && r !== "线索流失" && r !== "丢单" && r !== "异常状态") continue;
    合计[r]++;
    if (r === "成功交付") {
      const 钱 = 本位币份(p, 本位币);
      const 算 = 钱.数;
      if (钱.有外币) 外币++;
      合计.交付金额 += 算;
      const x = 行(p.ownerId);
      if (钱.有本位 && 待核算数(p)) { 交付待核++; x.交付金额待核 = (x.交付金额待核 ?? 0) + 1; }
      x.成功交付++;
      x.交付金额 += 算;
    } else if (r === "线索流失" || r === "丢单") 行(p.ownerId).没成++;
  }
  // 现在结局是「异常状态」的不算成交（E-789，同 加总一段）；「转订单」数照旧
  const 现异常 = new Set(留痕们.filter((l) => l.现结局 === "异常状态").map((l) => l.projectId));
  const 转订单ids = [...数过].filter((k) => k.startsWith("转订单:")).map((k) => k.slice("转订单:".length)).filter((id) => !现异常.has(id));
  const 交付ids = 结局们.filter((p) => 是交付(p.result)).map((p) => p.id);
  return {
    ...合计,
    ...(交付待核 > 0 ? { 交付金额待核: 交付待核 } : {}),
    成交: 成交笔数(转订单ids, 交付ids),
    外币,
    线索转商机: 现状转商机数(新),
    漏斗: 漏斗(新),
    按人: [...人.values()].sort((a, b) => b.交付金额 - a.交付金额 || b.成功交付 - a.成功交付 || b.转订单 - a.转订单 || b.转商机 - a.转商机 || b.新建 - a.新建),
  };
}

/**
 * 问数据「新增线索 / 线索转化率」按项目时的这批。同 report-run.ts 企业版按项目：
 * 排掉不算新建的，再只留从「线索」起步的（没有起步日志当线索）。转化 = 其中到过商机 / 订单的，退回线索也算。
 */
export function 问数据线索(项目们: readonly (一段项目 & { 起步阶段?: string | null; 到过阶段们?: string[] })[]): { 新增: number; 已转: number } {
  const 线索们 = 项目们.filter((p) => !不算新建(p) && (p.起步阶段 ?? "线索") === "线索");
  return { 新增: 线索们.length, 已转: 线索们.filter((p) => 最远阶段(p) >= 1).length };
}

/**
 * 问数据签约金额 / 单数：一段里第一次「商机 → 订单」的项目，金额用项目 amount，按币种加，不换汇、不走合同金额。
 * 同 report-run.ts 企业版按项目 的 contract_amount / contract_count（含 E-846 金额不算的项目）。输入按时间从早到晚。
 */
export function 问数据签约(
  留痕们: readonly { projectId: string; amount: number; currency: string }[],
  金额不算?: ReadonlySet<string>,
): { 笔数: number; 按币: 币种合计[] } {
  const 数过 = new Set<string>();
  const 单们 = 留痕们.filter((l) => !数过.has(l.projectId) && (数过.add(l.projectId), true));
  // 金额不算的项目（E-846 只因创建人看得到的）：单数照算，金额不加。
  // 加法同页面 sumRows（report-query.ts）：按币种分行、保留 0 行、不取整，所以不复用 按币种合计（它跳 0、四舍五入两位）。
  const 币们 = new Map<string, number>();
  for (const l of 单们) {
    if (金额不算?.has(l.projectId)) continue;
    币们.set(l.currency, (币们.get(l.currency) ?? 0) + l.amount);
  }
  const 按币 = [...币们].map(([币种, 合计]): 币种合计 => ({ 币种, 合计 })).sort((a, b) => b.合计 - a.合计);
  return { 笔数: 单们.length, 按币 };
}

/**
 * 不按项目的数据页（ReportsView）签约额：已经按选定币种滤过、签约日不晚于现在的合同，金额相加。
 * 同 overview/data.ts 加载复盘 的 total；amount 必须是 money-db 签约金额() 映射值，不传 Contract.amount 裸值。个人 / 团队只是合同归在谁头上，加法一样。
 */
export function 合同签约额(笔们: readonly { amount: number }[]): { 笔数: number; 金额: number } {
  return { 笔数: 笔们.length, 金额: 笔们.reduce((s, c) => s + c.amount, 0) };
}

/** 按实体 id 汇总签约。同 data.ts 的 agg：空的合成一行。同名不同 id 不加在一起 */
export function 按维汇总(笔们: readonly { amount: number; 维: { id: string; name: string } | null }[], 空名: string): { id: string; name: string; amount: number; count: number }[] {
  const m = new Map<string, { id: string; name: string; amount: number; count: number }>();
  for (const c of 笔们) {
    const id = c.维?.id ?? "__none__";
    const cur = m.get(id) ?? { id, name: c.维?.name ?? 空名, amount: 0, count: 0 };
    m.set(id, { ...cur, amount: cur.amount + c.amount, count: cur.count + 1 });
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}

/* ───────── 沟通、卡点、回款、客户分布、回收提醒 ───────── */

/**
 * 沟通条数。复盘沟通页签：总数含无效，无效另数，有效 = 总数 − 无效（review-tabs-db.ts 两次 count）。
 * 问数据 followups_count 在 SQL 里已经去掉无效，所以它的数 = 这里的「有效」，不是「总数」。
 * 没有「沟通密度」这个指标，这里不造。
 */
export function 沟通条数(条们: readonly { 无效?: boolean }[]): { 总数: number; 有效: number; 无效: number } {
  let 无效 = 0;
  for (const x of 条们) if (x.无效) 无效++;
  return { 总数: 条们.length, 有效: 条们.length - 无效, 无效 };
}

/**
 * 卡点分布。直接用 review-extras.ts 排卡点分布（T-0311：排序和计数收在一处，不再留拷贝）。
 * 页面取数先去掉「已解决」（review-extras-db.ts 卡点分布of）再交给这个函数；函数本身不滤状态。
 */
export const 卡点分布 = 排卡点分布;

/** 已回款 / 待回款 / 外币项目。同 review-extras.ts 算回款：只合本位币，不催回款的单（review-extras.ts 不催回款）不算待回款 */
export function 回款(
  们: readonly {
    contractAmount: number | null;
    contractCurrency: string | null;
    currency?: string | null;
    result: string | null;
    exceptionCategoryId?: string | null;
    entPayments: readonly { currency: string; amount: number; fxRate?: number | null }[];
    /** 多合同开着时合同合计里别的币种（金额第二刀 G）：本位币那份也要算待回款；关着没有 */
    别币?: readonly { 币种: string; 数: number }[];
  }[],
  本位币: string,
  /** 金额第二刀 C：「财务管理」开着且本位币是 CNY 时传 true：外币回款按各笔自己的汇率折进已回款，没有汇率的不进（数在 无率笔数）。不传 = 和以前完全一样 */
  折算 = false,
): { 已回款: number; 待回款: number; 外币项目: number; 无率笔数?: number } {
  let 已回款 = 0, 待回款 = 0, 外币项目 = 0, 无率笔数 = 0;
  for (const p of 们) {
    let 本币回 = p.entPayments.filter((x) => x.currency === 本位币).reduce((s, x) => s + x.amount, 0);
    let 冲待回 = 本币回;
    let 无率 = 0;
    const 合同币 = p.contractCurrency ?? p.currency ?? 本位币;
    if (折算 && 本位币 === "CNY") {
      // 外币回款先冲同币种的合同（美元合同的待回款由美元回款冲，不动人民币待回款）；项目里没有那个币种的合同时，才折人民币去冲主币种。没有汇率的不折、不冲，数在 无率笔数
      const 有合同币 = new Set<string>();
      if (p.contractAmount) 有合同币.add(合同币);
      for (const b of p.别币 ?? []) if (b.数 > 0) 有合同币.add(b.币种);
      for (const x of p.entPayments) {
        if (x.currency === 本位币) continue;
        if (typeof x.fxRate === "number" && x.fxRate > 0) {
          本币回 += x.amount * x.fxRate;
          if (!有合同币.has(x.currency)) 冲待回 += x.amount * x.fxRate;
        } else 无率++;
      }
      无率笔数 += 无率;
    } else 冲待回 = 本币回;
    const 有外币 = (折算 && 本位币 === "CNY" ? 无率 > 0 : p.entPayments.some((x) => x.currency !== 本位币)) || (!!p.contractAmount && 合同币 !== 本位币) || (p.别币 ?? []).some((b) => b.币种 !== 本位币 && b.数 > 0);
    if (有外币) 外币项目++;
    已回款 += 本币回;
    const 本币合同 = (p.contractAmount && 合同币 === 本位币 ? p.contractAmount : 0) + (p.别币 ?? []).filter((b) => b.币种 === 本位币).reduce((s, b) => s + b.数, 0);
    if (本币合同 && !不催回款(p))
      待回款 += Math.max(0, 本币合同 - 冲待回);
  }
  return 折算 && 本位币 === "CNY" ? { 已回款: Math.round(已回款 * 100) / 100, 待回款: Math.round(待回款 * 100) / 100, 外币项目, 无率笔数 } : { 已回款, 待回款, 外币项目 };
}

export type 分布条 = { 名: string; 数: number };
export type 客户分布数 = { 总数: number; 按国家: 分布条[]; 全部国家: 分布条[]; 未填国家: number; 按业务线: 分布条[] };
const 国家最多 = 9;

function 数一列(们: readonly { 键: string | null; 数: number }[]): { 有: 分布条[]; 空: number } {
  const 计 = new Map<string, number>();
  let 空 = 0;
  for (const g of 们) {
    const k = g.键?.trim();
    if (k) 计.set(k, (计.get(k) ?? 0) + g.数);
    else 空 += g.数;
  }
  return { 有: [...计].map(([名, 数]) => ({ 名, 数 })).sort((a, b) => b.数 - a.数 || a.名.localeCompare(b.名, "zh")), 空 };
}

function 排一列({ 有, 空 }: { 有: 分布条[]; 空: number }, 没填: string | null, 最多 = Infinity): 分布条[] {
  const 前 = 有.length > 最多 ? [...有.slice(0, 最多 - 1), { 名: "其他", 数: 有.slice(最多 - 1).reduce((s, x) => s + x.数, 0) }] : 有;
  return 空 && 没填 ? [...前, { 名: 没填, 数: 空 }] : 前;
}

/** 客户分布。同 review-extras.ts 排客户分布。国家榜最多 9 格（前 8 + 其他），地图用全部国家 */
export function 客户分布(
  国家们: readonly { addrCountry: string | null; _count: { _all: number } }[],
  线们: readonly { bizLine: string | null; _count: { _all: number } }[],
): 客户分布数 {
  const 国 = 数一列(国家们.map((g) => ({ 键: g.addrCountry, 数: g._count._all })));
  return {
    总数: 国家们.reduce((s, g) => s + g._count._all, 0),
    按国家: 排一列(国, null, 国家最多),
    全部国家: 国.有,
    未填国家: 国.空,
    按业务线: 排一列(数一列(线们.map((g) => ({ 键: g.bizLine, 数: g._count._all }))), "未填业务线"),
  };
}

/** 一组项目按节点数（旧名并到本套名）。同 review-extras.ts 按节点数 */
export function 按节点数(们: readonly { node: string }[], 字典: 阶段字典): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of 们) {
    const n = 本套名(p.node, 字典);
    m.set(n, (m.get(n) ?? 0) + 1);
  }
  return m;
}

/** 回收提醒。同 review-extras.ts 回收条们。超时回收没开 = 不摆条 */
export function 回收提醒(规则: 组织规则, 字典: 阶段字典, 各节点数: ReadonlyMap<string, number>): { 开: boolean; 条: { 阶段: "线索" | "商机"; 节点: string; 天数: number; 数: number }[]; 总数: number; 接管?: true } {
  if (!超时回收在跑(规则)) return { 开: false, 条: [], 总数: 0, ...(规则.超时回收.开 ? { 接管: true as const } : {}) };
  const 条: { 阶段: "线索" | "商机"; 节点: string; 天数: number; 数: number }[] = [];
  for (const 阶段 of ["线索", "商机"] as const)
    for (const 节点 of 字典.节点们[阶段]) {
      const 天数 = 节点超时天数(规则, 节点, 字典);
      if (天数) 条.push({ 阶段, 节点, 天数, 数: 各节点数.get(节点) ?? 0 });
    }
  let 总数 = 0;
  for (const n of 各节点数.values()) 总数 += n;
  return { 开: true, 条, 总数 };
}
