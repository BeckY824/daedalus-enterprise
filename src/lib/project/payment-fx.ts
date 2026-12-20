/**
 * 回款汇率的纯函数（金额第二刀 C 单）：浏览器和服务端都能引，不碰库、不碰网络、不读开关。
 * 口径（Even E-1146 / E-1242 / E-1254，M-金额-04）：回款按「款到那天」的汇率折人民币、一笔一个率；
 * 老回款没有率的不猜、不回填，单独数出来；人民币回款不取不存；合同与结算按赢单日那套，不在这里。
 * 调用方负责「关着财务管理就别传汇率字段进来」：行里没有 fxRate 一律当「没有率」。
 */
import { dayjs } from "@/lib/utils";
import { 币种名, 默认币种 } from "@/lib/currency";
import { 回款已确认 } from "./proof-rules";

export type 回款汇率字段 = {
  currency: string;
  amount: number;
  fxRate?: number | null;
  fxRateDay?: string | null;
  fxSource?: string | null;
  fxManual?: boolean;
  fxManualReason?: string | null;
  /** 财务确认人 + 确认时刻（金额第二刀 A 单两列）；确认时刻有值 = 已确认（唯一判断是 proof-rules 的 回款已确认） */
  confirmedById?: string | null;
  confirmedAt?: string | Date | null;
};

export const 手填来源 = "manual";
/** 财务手填汇率的合理区间，同 lib/fx/pairs（1 单位外币折多少人民币） */
export const 手填下限 = 0.0001;
export const 手填上限 = 1000;
export const 原因上限 = 200;

const 是外币 = (x: { currency: string }): boolean => x.currency !== 默认币种;
const 有率 = (x: 回款汇率字段): boolean => typeof x.fxRate === "number" && Number.isFinite(x.fxRate) && x.fxRate > 0;

/** 要不要显示「汇率待补」：外币、没有可用的率 */
export function 汇率待补(x: 回款汇率字段): boolean {
  return 是外币(x) && !有率(x);
}

/** 已确认：锁定。「已确认」只有一份判断（proof-rules 的 回款已确认，看确认时刻），这里不另写 */
export function 汇率已锁(x: 回款汇率字段): boolean {
  return 回款已确认(x);
}

export const 已确认话 = "财务已确认这笔回款，汇率不能再改";

/** B 单的确认动作也调这一个：这笔回款的汇率现在能不能改（人民币不用汇率、已确认拒改） */
export function 回款汇率可改(x: 回款汇率字段): { ok: true } | { ok: false; error: string } {
  if (!是外币(x)) return { ok: false, error: "人民币回款不用汇率" };
  if (汇率已锁(x)) return { ok: false, error: 已确认话 };
  return { ok: true };
}

export type 折算结果 = {
  /** 折成人民币的合计（人民币回款原样加；外币按各笔自己的率；没率的不进） */
  合计: number;
  /** 有率、折进去的外币笔数 */
  折了几笔: number;
  /** 外币但没有率、没进合计的笔数 */
  没率几笔: number;
};

const 两位 = (n: number): number => Math.round(n * 100) / 100;

export function 折人民币(们: readonly 回款汇率字段[]): 折算结果 {
  let 合计 = 0;
  let 折了几笔 = 0;
  let 没率几笔 = 0;
  for (const x of 们) {
    if (!是外币(x)) 合计 += x.amount;
    else if (有率(x)) {
      合计 += x.amount * (x.fxRate as number);
      折了几笔++;
    } else 没率几笔++;
  }
  return { 合计: 两位(合计), 折了几笔, 没率几笔 };
}

/** 「N 笔没有汇率，未计入折算」；没有就返回空串 */
export function 没率话(n: number): string {
  return n > 0 ? `${n} 笔没有汇率，未计入折算` : "";
}

/** 2026-03-05 → 3 月 5 日（空 / 写法不对 → 空串） */
export function 月日(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const d = dayjs(day);
  return d.isValid() ? `${d.month() + 1} 月 ${d.date()} 日` : "";
}

/** 率的写法：最多 4 位小数，去掉多余的 0；很小的率（日元）多留几位 */
export function 率字(rate: number): string {
  const s = rate >= 1 ? rate.toFixed(4) : Number(rate.toPrecision(4)).toString();
  return s.includes(".") && rate >= 1 ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

/** 每笔外币下面那一行：「按 3 月 5 日 1 美元 = 7.1 元」；手填的写「财务手填 1 美元 = …（原因）」；待补写「汇率待补」；人民币返回空串 */
export function 汇率说明(x: 回款汇率字段): string {
  if (!是外币(x)) return "";
  if (!有率(x)) return "汇率待补";
  const 等 = `1 ${币种名(x.currency)} = ${率字(x.fxRate as number)} 元`;
  if (x.fxManual) return x.fxManualReason ? `财务手填 ${等}（${x.fxManualReason}）` : `财务手填 ${等}`;
  const 日 = 月日(x.fxRateDay);
  return 日 ? `按 ${日} ${等}` : 等;
}

/** 合计旁边的折算口径一句（有外币才写）。没率笔数另用 没率话 */
export function 折算口径话(们: readonly 回款汇率字段[]): string {
  return 们.some(是外币) ? "外币按各笔款到日汇率折人民币" : "";
}

/** 校验手填：率在合理区间、原因必填（去空格后 1–200 字） */
export function 规整手填(rate: unknown, reason: unknown): { rate: number; reason: string } | { error: string } {
  const r = typeof rate === "number" ? rate : Number.NaN;
  if (!Number.isFinite(r) || r < 手填下限 || r > 手填上限) return { error: "汇率要填 1 单位外币折多少人民币（0.0001 到 1000 之间）" };
  const t = typeof reason === "string" ? reason.trim() : "";
  if (!t) return { error: "手填汇率要写原因" };
  if (t.length > 原因上限) return { error: `原因最多 ${原因上限} 个字` };
  return { rate: r, reason: t };
}
