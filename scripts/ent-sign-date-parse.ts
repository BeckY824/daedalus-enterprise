/**
 * 老订单备注里的「签订日期」能不能直接补进「签约日期」（T-0504 / E-1303 第四条 A）：纯函数，不连库、不读系统时钟（「现在」由调用方给）。
 * 比 report-query.ts 的 备注签订日期 严（那个是问数时展示用，取头一个能认的）：这里是要写进正式库的，拿不准的一律归「要人看」，不猜。
 *   只认「签订日期 / 签约日期」后面紧跟着的完整年月日；备注里还有别的完整日期、标签写了两次、缺年份、日期不存在、
 *   晚于今天 / 建单日 / 结清日、早于公司业务起始的，都不写。界限全部取库里的字段，不写死日历日期。
 */
import { beijingDay } from "../src/lib/business-clock";
import { 认签约日期 } from "../src/lib/project/sign-date";

export const 要人看类 = ["没写是签订日期", "缺年份", "写不全", "多个日期", "日期不存在", "晚于今天", "晚于建单", "晚于结清", "早于业务起始"] as const;
export type 要人看 = (typeof 要人看类)[number];
export type 没登记 = "备注空" | "没写签订日期";
export type 界限 = { 现在: Date; 建单: Date; 结清: (Date | null)[]; 业务起始: Date };
export type 认出 = { 类: "可补"; 日: string; 值: Date } | { 类: 要人看 | 没登记 };

/** 完整年月日：年要四位，前后不能还连着数字（合同号、编号里的一段不算） */
const 日期式 = String.raw`(?<![\d])(\d{4})\s*(?:([-/.])\s*(\d{1,2})\s*\2\s*(\d{1,2})|年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?)(?!\s*[-/.]?\d{1,}(?!\d*\s*[:：]))`;
const 标签式 = /签(?:订|约)日期\s*:?\s*/g;
const 成串 = (m: RegExpExecArray | RegExpMatchArray) => `${m[1]}-${(m[3] ?? m[5]).padStart(2, "0")}-${(m[4] ?? m[6]).padStart(2, "0")}`;

export function 认备注(备注: string | null | undefined, 界: 界限): 认出 {
  const 文 = (备注 ?? "").normalize("NFKC"); // 全角数字、全角冒号统一成半角
  if (!文.trim()) return { 类: "备注空" };
  const 全部 = new Set([...文.matchAll(new RegExp(日期式, "g"))].map(成串));
  const 标签们 = [...文.matchAll(标签式)].map((m) => 文.slice(m.index + m[0].length));
  if (!标签们.length) return { 类: 全部.size ? "没写是签订日期" : "没写签订日期" };
  const 头 = new RegExp(`^${日期式}`);
  const 认的 = 标签们.map((t) => 头.exec(t)).map((m) => (m ? 成串(m) : null));
  if (全部.size > 1 || (认的.length > 1 && 认的.includes(null))) return { 类: "多个日期" };
  const 日 = 认的[0];
  if (!日) return { 类: /^(?:\d{2}\s*[-/.年]\s*)?\d{1,2}\s*[-/.月]\s*\d{1,2}(?!\d)/.test(标签们[0]) ? "缺年份" : "写不全" };
  // 和界面上填签约日期同一个转换（北京那天 00:00）；日子先单独判，才分得开「不存在」和「晚于今天」
  const 时 = new Date(`${日}T00:00:00+08:00`);
  if (Number.isNaN(时.getTime()) || beijingDay(时) !== 日) return { 类: "日期不存在" };
  const 认 = 认签约日期(日, 界.现在);
  if (!认.ok || !认.值) return { 类: "晚于今天" };
  if (日 > beijingDay(界.建单)) return { 类: "晚于建单" };
  if (界.结清.some((d) => d && 日 > beijingDay(d))) return { 类: "晚于结清" };
  if (日 < beijingDay(界.业务起始)) return { 类: "早于业务起始" };
  return { 类: "可补", 日, 值: 认.值 };
}
