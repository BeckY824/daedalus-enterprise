"use client";

import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { App, DatePicker, Tooltip } from "antd";
import type { Dayjs } from "dayjs";
import dayjsGenerateConfig from "@rc-component/picker/generate/dayjs";
import { businessDayjs, businessTimeZone } from "@/lib/business-clock";
import { 补近年 } from "@/lib/nearest-year";
import { 判手打, type 手打规矩 } from "@/lib/typed-date";

/** 日期面板的今天/此刻及键盘输入也使用业务时区，防止与页面分组、服务端保存不同日。 */
const 配 = (往: "以后" | "以前"): typeof dayjsGenerateConfig => ({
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
const 以后配 = 配("以后"), 以前配 = 配("以前");
const BusinessDatePicker = DatePicker.generatePicker<Dayjs>(以后配);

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
type 单框参 = ComponentProps<typeof BusinessDatePicker>;
/**
 * 手打的字不悄悄丢（T-1678）：原件带钟点时，打完有效的时间直接点别处，字就没了；面板常开、一离开就收起的格子也一样；
 * 打了选不了的日子、认不出的写法，也是不声不响变回原样。
 * 这里在离开那一刻看一眼打的字：有效就收下（和按 Tab、回车一样），收不下的在框边写明原因。按 Esc 是自己不要了，不管。
 * 自带 preserveInvalidOnBlur 的（合同日期）错字本来就留在框里、由表单校验说，整套不插手
 */
function withTyped(Raw: typeof BusinessDatePicker, 读: typeof dayjsGenerateConfig) {
  return function TypedDatePicker(props: 单框参) {
    const { message } = App.useApp();
    const 打过 = useRef(false);
    /** 离开时这里已经交过的那个值：原件随后再交同一个就不重复交（有的格子一改就写库） */
    const 刚收 = useRef<string | null>(null);
    const [话, set话] = useState<string | null>(null);
    const [第几个, set第几个] = useState(0);
    const 没看到 = useRef<(() => void) | null>(null);
    const 说 = (x: string) => { set话(x); 没看到.current = () => void message?.warning?.(x); };
    const 不说了 = () => { set话(null); 没看到.current = null; };
    useEffect(() => {
      if (!话) return;
      const t = setTimeout(() => { set话(null); 没看到.current = null; }, 8000);
      return () => clearTimeout(t);
    }, [话]);
    // 说明刚写出来，格子或弹窗就收起来了：改在页顶说，不能跟着没了
    useEffect(() => () => 没看到.current?.(), []);
    const 串 = (d: Dayjs | null) => d?.format("YYYY-MM-DD HH:mm:ss") ?? "";
    const 判 = (e: { target: EventTarget }) => 判手打((e.target as HTMLInputElement).value ?? "", props as 手打规矩, (字, 式) => 读.locale.parse("zh_CN", 字, 式), businessDayjs());
    const 管 = !props.preserveInvalidOnBlur;
    return (
      <Tooltip open={!!话} title={<span role="alert">{话}</span>}>
        <Raw
          key={第几个}
          {...props}
          // 换上来的新框不再抢焦点：人已经点到别处了
          autoFocus={第几个 ? false : props.autoFocus}
          popupAlign={{ ...横挪, ...props.popupAlign }}
          onChange={(d, 字) => {
            const 重 = 刚收.current !== null && 刚收.current === 串(d as Dayjs | null);
            刚收.current = null;
            if (重) return;
            打过.current = false;
            不说了();
            props.onChange?.(d, 字);
          }}
          onFocus={(e, 况) => { 刚收.current = null; props.onFocus?.(e, 况); }}
          onKeyDown={(e: KeyboardEvent<HTMLElement>, 拦: () => void) => {
            if (e.key === "Escape") 打过.current = false;
            else if ((e.key === "Enter" || e.key === "Tab") && 打过.current && 管) { const 果 = 判(e); if (果 && "话" in 果) 说(果.话); }
            else if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Process") { 打过.current = true; 刚收.current = null; 不说了(); }
            props.onKeyDown?.(e, 拦);
          }}
          onBlur={(e, 况) => {
            const 去 = e.relatedTarget as Element | null;
            if (管 && 打过.current && !去?.closest?.(".ant-picker-dropdown")) {
              打过.current = false;
              const 果 = 判(e);
              if (果 && "收" in 果) {
                刚收.current = 串(果.收);
                不说了();
                props.onChange?.(果.收 as Parameters<NonNullable<单框参["onChange"]>>[0], 果.字);
              } else if (果) {
                说(果.话);
                // 换一个新框：原件会把没收下的字留在框里，看着像存上了
                if (props.open === undefined) set第几个((n) => n + 1);
              }
            }
            props.onBlur?.(e, 况);
          }}
        />
      </Tooltip>
    );
  };
}
const 日期框 = Object.assign(withTyped(BusinessDatePicker, 以后配), BusinessDatePicker) as unknown as typeof BusinessDatePicker;
/** 记「发生时间」的日期框：手打月日不写年份时往回认（默认的往后认，给约下次用） */
export const PastDatePicker = withTyped(DatePicker.generatePicker<Dayjs>(以前配), 以前配) as unknown as typeof BusinessDatePicker;
export default 日期框;
