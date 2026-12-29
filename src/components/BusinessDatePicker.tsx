"use client";

import type { ComponentProps } from "react";
import { DatePicker } from "antd";
import type { Dayjs } from "dayjs";
import dayjsGenerateConfig from "@rc-component/picker/generate/dayjs";
import { businessDayjs, businessTimeZone } from "@/lib/business-clock";
import { 补近年 } from "@/lib/nearest-year";

/** 日期面板的今天/此刻及键盘输入也使用业务时区，防止与页面分组、服务端保存不同日。 */
const 造 = (往: "以后" | "以前") => DatePicker.generatePicker<Dayjs>({
  ...dayjsGenerateConfig,
  getNow: () => businessDayjs(),
  getFixedDate: value => businessDayjs(dayjsGenerateConfig.getFixedDate(value).format("YYYY-MM-DD")),
  locale: {
    ...dayjsGenerateConfig.locale,
    parse: (locale, text, formats) => {
      if (!businessTimeZone()) {
        const 认出 = dayjsGenerateConfig.locale.parse(locale, text, formats);
        return 认出 && 补近年(text, 认出, businessDayjs(), 往);
      }
      // 先按UTC校验墙钟文本，纽约不存在的02:30并不影响北京同日合法的02:30。
      for (const format of formats) {
        const parsed = /[wW]o/.test(format)
          ? dayjsGenerateConfig.locale.parse(locale, text, [format])
          : businessDayjs.utc(text, format, true);
        if (parsed?.isValid()) return businessDayjs(补近年(text, parsed, businessDayjs(), 往).format("YYYY-MM-DDTHH:mm:ss.SSS")).locale(locale === "zh_CN" ? "zh-cn" : locale.split("_")[0]);
      }
      return null;
    },
  },
});
const BusinessDatePicker = 造("以后");

/** 范围弹层整块留在视口里：框在矮屏中间时上下翻都放不下，再往回挪（盖住框的一部分，好过点不到）。比视口还高的弹层另在样式里限高、自己滚。间隙 offset 归零：组件往回挪时会把它多算一次，正好出屏 4px */
const 范围原件 = BusinessDatePicker.RangePicker;
const 贴屏: ComponentProps<typeof 范围原件>["popupAlign"] = { offset: [0, 0], overflow: { adjustX: 1, adjustY: 1, shiftY: true } };
/* biz-range-pop：手机上两个月上下叠、限高自己滚；带预设的更宽（biz-range-wide），窄屏档就叠。样子在 styles/04-common.css */
BusinessDatePicker.RangePicker = function 范围框(props: ComponentProps<typeof 范围原件>) {
  const 类 = props.presets?.length ? "biz-range-pop biz-range-wide" : "biz-range-pop";
  return <范围原件 popupAlign={贴屏} {...props} classNames={{ popup: { root: 类 } }} />;
} as typeof 范围原件;
/* 单个日期框：手机上面板宽 330，框在屏中间时左右翻都放不下（验收日期左边出屏 70、签约日期右边出屏 51），再横着挪回屏里；竖着也一样（回复时间在屏中部时面板顶出屏 135，点不到年月）；放得下时照旧和框左对齐。用处自带 popupAlign（签约日期往下让出按钮）时合在一起，不丢横挪。offset 归零同范围框：往回挪时它被多算一次，上下出屏 4px（T-1298） */
const 横挪: ComponentProps<typeof BusinessDatePicker>["popupAlign"] = { offset: [0, 0], overflow: { adjustX: 1, adjustY: 1, shiftX: true, shiftY: true } };
const 日期框 = Object.assign(
  function 日期框(props: ComponentProps<typeof BusinessDatePicker>) { return <BusinessDatePicker {...props} popupAlign={{ ...横挪, ...props.popupAlign }} />; },
  BusinessDatePicker,
) as unknown as typeof BusinessDatePicker;
/** 记「发生时间」的日期框：手打月日不写年份时往回认（默认的往后认，给约下次用） */
const 往前件 = 造("以前");
export const PastDatePicker = function 往前日期框(props: ComponentProps<typeof 往前件>) { return <往前件 {...props} popupAlign={{ ...横挪, ...props.popupAlign }} />; } as unknown as typeof BusinessDatePicker;
export default 日期框;
