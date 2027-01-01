/** 企业版导入清洗：一格一格认值的纯函数（是否、赢率、时间、状态、级别、按类校验；从 clean.ts 搬出来，行为不变） */
import { CUSTOMER_SOURCES, TRADE_SOURCES } from "../constants";
import { 国家候选 } from "@/lib/customer-extra";
import { businessDayjs } from "../business-clock";
import { parseDateInput } from "../date-input";
import { 认日期 } from "../import/plan";
import { 企业级别 } from "@/lib/biz-core/customer-v2";
import { 认金额 } from "../money-input";
import type { 格式类 } from "./types";

/** 是 / 否：关键联系人这种格子 */
export function 认是否(v: string): boolean {
  return /^(是|y|yes|true|1|√|✓|主|主要|关键)$/i.test(v.trim());
}

/** 赢率：「60%」「60」「0.6」都认成 60。认不出返回 null */
export function 认赢率(v: string): number | null {
  const s = v.trim().replace(/[%％]$/, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  let n = Number(s);
  if (n > 0 && n < 1 && s.includes(".")) n *= 100;
  return n >= 0 && n <= 100 ? Math.round(n) : null;
}

/**
 * 跟进时间要带时分（同一天几次跟进得排得出先后）。日期部分走大批导入的 认日期（同一套写法），
 * 再认后面的「14:30」「14:30:05」或 Excel 序列号的小数部分。认不出返回 null
 */
export function 认时间(v: string): Date | null {
  const d = 认日期(v);
  if (!d) return null;
  // +0800 这种不带冒号的时区也算写明了，规整成 +08:00
  const s = v.trim().replace(/(\d:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})(\d{2})$/, "$1$2:$3");
  // 写明了时区的（浏览器解析 xlsx 变成的 ISO 串）本来就是一个确定的时刻，不再当墙钟
  if (/(?:Z|[+-]\d{2}:\d{2})$/.test(s)) {
    const 时刻 = parseDateInput(s);
    if (时刻) return 时刻;
  }
  // 认日期 落的是业务时区那一天的零点，时分也要按业务时区设：原来 d.setHours 按进程时区，
  // 本机伦敦跑导入时所有沟通时间早 16–17 小时（11-02）。没有业务时区（桌面端）businessDayjs 就是本机时区，和原来一样
  const 设时分 = (那天: Date, h: number, m: number, sec: number) => businessDayjs(那天).hour(h).minute(m).second(sec).millisecond(0).toDate();
  if (/^\d{4,6}\.\d+$/.test(s)) {
    // 连日期一起取整到秒：23:59:59.9 进到第二天零点时日期跟着进，不会日期进一次、时分又进一次
    const 总秒 = Math.round(Number(s) * 86400);
    const 秒 = 总秒 % 86400;
    return 设时分(认日期(String(Math.floor(总秒 / 86400))) ?? d, Math.floor(秒 / 3600), Math.floor((秒 % 3600) / 60), 秒 % 60);
  }
  const t = /[\sT日](\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?/.exec(s);
  if (t) {
    const [h, m, sec] = [Number(t[1]), Number(t[2]), Number(t[3] ?? 0)];
    if (h < 24 && m < 60 && sec < 60) return 设时分(d, h, m, sec);
  }
  return d;
}

export const 国家们: string[] = 国家候选.flatMap((g) => g.国家);
export const 来源们: string[] = [...new Set<string>([...CUSTOMER_SOURCES, ...TRADE_SOURCES])];

/** 一格按类再认一遍：AI 回的、人改的都要过这一关，认不出返回 null（不用） */
export function 校验格式(类: 格式类, v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (类 === "金额") {
    const n = 认金额(s);
    return n === null ? null : String(n);
  }
  if (类 === "日期" || 类 === "时间") {
    const d = 类 === "日期" ? 认日期(s) : 认时间(s);
    if (!d) return null;
    const 年 = businessDayjs(d).year();
    return 年 >= 1990 && 年 <= 2100 ? s : null;
  }
  return (类 === "国家" ? 国家们 : 来源们).includes(s) ? s : null;
}

/** 商机状态列：赢 / 输 / 进行中 */
export function 认商机状态(v: string): "WON" | "LOST" | "OPEN" {
  if (/赢|成交|签约|won/i.test(v) && !/未成交/.test(v)) return "WON";
  if (/输|丢|失败|未成交|lost|关闭|closed/i.test(v)) return "LOST";
  return "OPEN";
}

/** 跟进记录的状态：大多是已完成；「待办 / 未完成」算待处理 */
export function 认跟进记录状态(v: string): string {
  if (/待|未完成|计划|todo|pending/i.test(v)) return "待处理";
  if (/已发送|sent/i.test(v)) return "已发送";
  return "已完成";
}

/** 客户级别只认企业版的 S / A / B / C（定稿 P5 第 23 条）：「S级」「a类」认成大写一个字母，老的 D 并进 C，别的认不出 */
export function 认等级(v: string): string | null {
  const m = /^([a-dsA-DS])(类|級|级|档|$)/.exec(v.trim());
  return m ? 企业级别(m[1]) : null;
}
