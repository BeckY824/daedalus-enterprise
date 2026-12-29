import type { Dayjs } from "dayjs";

/** 日期框上和「这个日子能不能选」有关的几个参数（antd 单个日期框的同名参数） */
export type 手打规矩 = {
  format?: unknown; showTime?: unknown; picker?: string; multiple?: boolean; value?: Dayjs | null;
  minDate?: Dayjs; maxDate?: Dayjs;
  disabledDate?: (d: Dayjs, 况: { type: "date" }) => boolean;
  disabledTime?: (d: Dayjs) => { disabledHours?: () => number[]; disabledMinutes?: (时: number) => number[] } | undefined;
};

/** 离开日期框时框里那串手打的字：收得下 = 收；收不下 = 给人看的原因；空着、没改、不归这里管 = null */
export function 判手打(原字: string, 规: 手打规矩, 读: (字: string, 式: string[]) => Dayjs | null, 现在: Dayjs): { 收: Dayjs; 字: string } | { 话: string } | null {
  const 字 = 原字.trim();
  if (!字 || 规.multiple || (规.picker && 规.picker !== "date")) return null;
  const 式们 = (规.format == null ? (规.showTime ? ["YYYY-MM-DD HH:mm:ss", "YYYY-MM-DD HH:mm"] : ["YYYY-MM-DD"]) : [规.format].flat()).filter((x): x is string => typeof x === "string");
  if (!式们.length) return null;
  const d = 读(字, 式们);
  if (!d?.isValid()) return { 话: `没认出「${字}」，没有改。请打成 ${现在.format(式们[0])} 这样` };
  if (规.value?.format(式们[0]) === d.format(式们[0])) return null;
  const 日不行 = !!规.disabledDate?.(d, { type: "date" }) || !!规.minDate?.isAfter(d, "day") || !!规.maxDate?.isBefore(d, "day");
  if (日不行) return { 话: `${d.format("YYYY-MM-DD")} 这天不能选，没有改` };
  const 禁 = 规.showTime ? 规.disabledTime?.(d) : undefined;
  if (禁?.disabledHours?.().includes(d.hour()) || 禁?.disabledMinutes?.(d.hour()).includes(d.minute())) return { 话: `${d.format("YYYY-MM-DD HH:mm")} 这个时间不能选，没有改` };
  return { 收: d, 字 };
}
