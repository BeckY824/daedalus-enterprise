/**
 * 重要日子提醒（T-0754，E-1661 第 5 条 + E-1667）的纯计算：设置长什么样、哪天该提醒哪几件。不碰库。
 * 提醒日 = 那件事的日子往前数「提前几天」，落在周末 / 放假就再提前到之前最后一个工作日（调休、公司自定日同 是工作日）。
 * 只认「今天 == 提醒日」：提前天数改大后那天已经过了的，今年不补。
 */
import { 前一天, 下一天, 是工作日, 节假日表 } from "@/lib/biz-core/cn-workday";
import { 节日名们, 提前上限, 自定义上限, type 提前项, type 自定义日, type 重要日子设置 } from "./important-days-words";

export const 重要日子key = "enterprise.important_days";
export const 重要日子水位key = "enterprise.important_days.done";
export const 重要日子已发key = "enterprise.important_days.sent";

const 天数 = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 提前上限 ? v : 1);
const 项 = (v: unknown): 提前项 => {
  const x = (v ?? {}) as Partial<提前项>;
  return { 开: x.开 !== false, 提前: 天数(x.提前) };
};

/** 是个真日子（YYYY-MM-DD） */
export const 是日期 = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** 库里读出来的整理成完整一份；没存过 = 总开关关，其余默认开、提前 1 天 */
export function 规整设置(v: unknown): 重要日子设置 {
  const x = (v ?? {}) as { 开?: unknown; 节假日?: Record<string, unknown>; 生日?: unknown; 自定义?: unknown };
  const 自定义 = (Array.isArray(x.自定义) ? x.自定义 : []).flatMap((c: Partial<自定义日>) => {
    const 名 = typeof c?.名 === "string" ? c.名.trim().slice(0, 30) : "";
    if (!名 || typeof c.id !== "string" || !/^[\w-]{1,40}$/.test(c.id) || typeof c.日 !== "string" || !是日期(c.日)) return [];
    return [{ id: c.id, 名, 日: c.日, 每年: c.每年 !== false, ...项(c) }];
  }).slice(0, 自定义上限);
  return { 开: x.开 === true, 节假日: Object.fromEntries(节日名们.map((n) => [n, 项(x.节假日?.[n])])), 生日: 项(x.生日), 自定义 };
}

export function 提醒日(事日: string, 提前: number): string {
  let d = 事日;
  for (let i = 0; i < 提前; i++) d = 前一天(d);
  for (let i = 0; i < 60 && !是工作日(d); i++) d = 前一天(d);
  return d;
}

/** 生日里认出月日（带不带年都行）；认不出 = null */
export function 认月日(s: string | null | undefined): string | null {
  const m = /^\s*(?:\d{4}\s*[-/.年]|-{2})?\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?\s*$/.exec(s ?? "");
  if (!m) return null;
  const md = `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return 是日期(`2000-${md}`) ? md : null; // 2000 是闰年，2 月 29 日认得出
}

const 是闰年 = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** 这个日子是哪几个月日的生日：平年 2 月 28 日连 29 日生的一起 */
export const 生日月日们 = (日: string): string[] => (日.slice(5) === "02-28" && !是闰年(+日.slice(0, 4)) ? ["02-28", "02-29"] : [日.slice(5)]);

export type 事件 = { 类: "节假日" | "自定义"; 标: string; 名: string; 日: string };

/** 今天该提醒什么：节假日 / 自定义日期（带各自的日子），和「哪几天过生日的」 */
export function 今天的事(设: 重要日子设置, 今: string): { 事们: 事件[]; 生日日: string[] } {
  const 事们: 事件[] = [];
  const 生日日: string[] = [];
  if (!是工作日(今)) return { 事们, 生日日 }; // 提醒日一定是工作日
  let d = 今;
  // 往后看：提前上限 + 最长的连休
  for (let i = 0; i <= 提前上限 + 20; i++, d = 下一天(d)) {
    if (设.生日.开 && 提醒日(d, 设.生日.提前) === 今) 生日日.push(d);
    for (const [起, , 名] of 节假日表[+d.slice(0, 4)]?.放假 ?? []) {
      const c = 起 === d ? 设.节假日[名] : undefined;
      if (c?.开 && 提醒日(d, c.提前) === 今) 事们.push({ 类: "节假日", 标: 名, 名, 日: d });
    }
    for (const c of 设.自定义) {
      const 中 = c.每年 ? 生日月日们(d).includes(c.日.slice(5)) : c.日 === d;
      if (c.开 && 中 && 提醒日(d, c.提前) === 今) 事们.push({ 类: "自定义", 标: c.id, 名: c.名, 日: d });
    }
  }
  return { 事们, 生日日 };
}
