/**
 * 外汇交易中心「人民币汇率中间价」支持的币种与报价方式（12-14 curl 实测 25 个）。
 * 三种报价：直接（1 单位外币 = v 人民币）、百单位（100 单位外币 = v 人民币，目前只有日元）、反向（1 人民币 = v 外币）。
 * 统一换成「1 单位外币 = 多少人民币」。纯函数，不碰网络，客户端服务端都能引。
 */
/** 当天没报价时最多往前找几天。放这里：界面也要写这个数，不能为它把取数和放假表带进浏览器 */
export const 最多往前天数 = 10;

export type 报价方式 = "direct" | "per100" | "reverse";
export type 币种报价 = { pair: string; kind: 报价方式 };

const 直接 = ["USD", "EUR", "HKD", "GBP", "AUD", "NZD", "SGD", "CHF", "CAD"];
const 反向 = ["MOP", "MYR", "RUB", "ZAR", "KRW", "AED", "SAR", "HUF", "PLN", "DKK", "SEK", "NOK", "TRY", "MXN", "THB"];

export function 查报价(currency: string): 币种报价 | null {
  if (直接.includes(currency)) return { pair: `${currency}/CNY`, kind: "direct" };
  if (currency === "JPY") return { pair: "100JPY/CNY", kind: "per100" };
  if (反向.includes(currency)) return { pair: `CNY/${currency}`, kind: "reverse" };
  return null;
}

export const 支持的币种: string[] = [...直接, "JPY", ...反向];

/** 把接口里的原始报价换成「1 单位外币折多少人民币」；不是有限正数返回 null。 */
export function 换算人民币(raw: number, kind: 报价方式): number | null {
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const v = kind === "direct" ? raw : kind === "per100" ? raw / 100 : 1 / raw;
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 数值离谱的判定：换算后每单位外币应落在 0.0001～1000 元之间（KRW 约 0.005、GBP 约 9，留足余量）。 */
export const 合理下限 = 0.0001;
export const 合理上限 = 1000;
