/**
 * 下一步时间日期选择器的共用属性（F-062 阶段二）：各入口的 DatePicker 展开 {...下一步选择器属性} 即得「日期 + 时刻」，
 * 选日期后时刻默认 08:30，分钟步长 5。快捷钮、默认值用 几天后默认钟点。一律北京业务钟（lib/utils 的 dayjs）。
 */
import { dayjs } from "@/lib/utils";
import { 默认钟点 } from "./next-step-time";

export const 钟点格式 = "YYYY-MM-DD HH:mm";

/** N 天后的默认钟点串「YYYY-MM-DD 08:30」（北京） */
export const 几天后默认钟点 = (天: number): string => `${dayjs().add(天, "day").format("YYYY-MM-DD")} ${默认钟点}`;

const 区间 = (止: number) => Array.from({ length: 止 }, (_, i) => i);

/** 今天已过去的钟点不能选（选了会马上触发提醒）；别的日子不限。传给 DatePicker 的 disabledTime */
export const 禁已过钟点 = (d?: { isSame: (o: ReturnType<typeof dayjs>, u: "day") => boolean } | null) => {
  const 此刻 = dayjs();
  if (!d || !d.isSame(此刻, "day")) return {};
  return {
    disabledHours: () => 区间(此刻.hour()),
    disabledMinutes: (时: number) => (时 === 此刻.hour() ? 区间(此刻.minute()) : []),
  };
};

/** 展开到 DatePicker 上：<DatePicker {...下一步选择器属性()} />；选日期后时刻默认 08:30 */
export const 下一步选择器属性 = () => ({
  format: 钟点格式,
  classNames: { popup: { root: "nst-pop" } },
  disabledTime: 禁已过钟点,
  showTime: { format: "HH:mm", minuteStep: 5 as const, showSecond: false, defaultValue: dayjs().hour(8).minute(30).second(0).millisecond(0) },
});
