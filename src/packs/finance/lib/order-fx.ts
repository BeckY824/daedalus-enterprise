/**
 * 赢单日汇率的纯函数（1217A-191，Even E-1157 / E-1149 / E-1146）：合同金额、结算金额折人民币。浏览器和服务端都能引，不碰库、不碰网络、不读开关。
 * 口径：进订单那天一单取一次（按币种一行）；没有率的不进合计、不按 1:1 混；人民币不折。回款汇率（款到日）是另一套，见 payment-fx.ts，这里只复用它的折算和文案。
 */
import { 默认币种 } from "@/lib/currency";
import { 最多往前天数 } from "@/lib/fx/pairs";
import { 折人民币, 没率话, 手填下限, 手填上限, 率字, 月日 } from "@/packs/finance/lib/payment-fx";

export type 赢单汇率行 = {
  currency: string;
  rate: number | null;
  /** 进订单那天（请求日） */
  day: string;
  rateDay: string | null;
  source: "auto" | "manual";
  /** 财务确认人名；确认时刻 ISO；有确认时刻 = 已锁定 */
  确认人: string | null;
  确认于: string | null;
};

export type 赢单汇率块 = { 行: 赢单汇率行[]; 能录: boolean; /** 已锁定但结算没确认 / 提成上线前已固定：系统管理员可直接改（原因必填） */ 能改锁定?: boolean };

export const 汇率没录话 = "汇率没录，没算进合计";
export const 必须录话 = "必须录汇率：没有汇率的订单不能折人民币，也不进合计";
export const 汇率已锁话 = "财务已确认这个汇率；要改请系统管理员先撤销结算确认";

export const 差得多话 = "和当天中间价差得多，确认就用这个？";
export const 手录要原因话 = "手录或改动汇率要写原因";
export const 原因上限话 = "原因最多 200 字";
export const 手录原因上限 = 200;
export const 汇率变了话 = "页面上的汇率已经变了，刷新后再确认";
export const 没取到话 = "汇率未取到，请稍后重试，或在这里手动录汇率和原因";
export const 不知哪天话 = "不知道哪天进的订单，请手动录";
/**
 * 点「重取」没取到时页面上说的那句（1218A T-0508①）：按服务端回的原因说，不再一律说「还没公布」——
 * 连不上 / 超时 / 来源格式变了，说「还没公布」会让人白等。没给原因（老回包）= 原来那句。录法 = 订单写「直接录」、回款写「手填」
 */
export function 取不到话(原因: string | undefined, 录法: string = "直接录"): string {
  const 尾 = `，或者${录法}`;
  switch (原因) {
    case "network": case "timeout": return `连不上汇率来源（外汇交易中心中间价），请检查服务器的外网后再取${尾}`;
    case "bad_format": return `汇率来源返回的内容和预期不一样，暂时没法自动取，请${录法}并告知开发`;
    case "unsupported_currency": return `汇率来源没有这个币种的中间价，请${录法}`;
    case "no_quote_in_window": return `往前 ${最多往前天数} 天都查不到这个币种的中间价，请${录法}`;
    case "out_of_range": return `取到的汇率数值不合理，已丢弃，请${录法}`;
    case "bad_input": return `币种或日期写法不对，没法自动取，请${录法}`;
    default: return `这个日期的汇率还没公布，晚点再取${尾}`;
  }
}
/** 手录的和自动取到的差 20% 以上 */
export const 差得多吗 = (手录: number, 自动: number): boolean => 自动 > 0 && Math.abs(手录 - 自动) / 自动 >= 0.2;

export const 赢单汇率已锁 = (r: { 确认于: string | null }): boolean => !!r.确认于;

export function 规整赢单汇率(rate: unknown): { rate: number } | { error: string } {
  const r = typeof rate === "number" ? rate : Number.NaN;
  if (!Number.isFinite(r) || r < 手填下限 || r > 手填上限) return { error: "汇率要填 1 单位外币折多少人民币（0.0001 到 1000 之间）" };
  return { rate: r };
}

export type 折格 = { 币: string; 数: number };
export type 折人民币格 = { 种: "无" } | { 种: "有"; 合计: number; 没录: string[] };

/**
 * 一格（合同或结算）按币种列表折人民币：全是人民币 → 无（不显示）；外币有率的折进去；没率的列出币种，界面写「汇率没录，没算进合计」。
 * 同一格里人民币部分原样加（多币种合同里有人民币那份）。
 */
export function 折人民币格of(们: readonly 折格[], 行们: readonly 赢单汇率行[]): 折人民币格 {
  const 外 = 们.filter((x) => x.币 !== 默认币种);
  if (!外.length) return { 种: "无" };
  const 表 = new Map(行们.map((r) => [r.currency, r.rate]));
  const 出 = 折人民币(们.map((x) => ({ currency: x.币, amount: x.数, fxRate: 表.get(x.币) ?? null })));
  const 没录 = [...new Set(外.filter((x) => !(((表.get(x.币) ?? 0) as number) > 0)).map((x) => x.币))];
  return { 种: "有", 合计: 出.合计, 没录 };
}

/** 汇率一句：按 3 月 5 日 1 美元 = 7.1 元（来源自动 / 财务录） */
export function 赢单汇率说明(r: 赢单汇率行, 币名: string): string {
  if (r.rate == null) return "汇率没录";
  const 日 = 月日(r.rateDay ?? r.day);
  return `${日 ? `按 ${日} ` : ""}1 ${币名} = ${率字(r.rate)} 元（${r.source === "manual" ? "财务录" : "自动取"}${r.确认人 ? `，${r.确认人}已确认` : ""}）`;
}

/** 一批订单没率几单的提示（给合计旁用） */
export const 几单没录话 = (n: number): string => 没率话(n).replace("笔没有汇率，未计入折算", "单汇率没录，没算进折人民币合计");
