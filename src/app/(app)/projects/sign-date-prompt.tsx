"use client";

import { createElement, useRef, useState, type FormEvent } from "react";
import { Modal, Typography, message, type ModalFuncProps } from "antd";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import DatePicker from "@/components/BusinessDatePicker";
import { beijingDay } from "@/lib/business-clock";
import { 进订单要签约日期话, 取消推进话 } from "@/lib/project/sign-date";
import { 改项目节点 as 原改项目节点 } from "@/actions/project-actions";

const 成串 = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");
/** 和服务端 认签约日期 同一个「今天」（北京日） */
const 是未来 = (d: dayjs.Dayjs) => 成串(d) > beijingDay(new Date());

/** 面板往下让出一排按钮（日期框下沿到按钮下沿）：开着也不盖「填好并推进」 */
const 面板让位 = { offset: [0, 56] };

/**
 * 弹框里的日期框（T-0755）：面板点选、手敲（不用按回车）都算。
 * 手敲出一个收得下的完整日期，面板自己收起；点框、回车、接着改字会再打开。
 * 框里显示什么日期，交出去的就是什么日期：手敲的没敲完、敲错、敲成未来的不收，离开时框清空，不拿之前那个日期顶上
 * 初 = 打开时先填好的日期（YYYY-MM-DD）；历史留存划转的申请框也用这一个（LegacyTransfer.tsx）
 */
export function SignDateField({ 定, 初 = null }: { 定: (日: string | null) => void; 初?: string | null }) {
  const [值, set值] = useState<dayjs.Dayjs | null>(() => (初 ? dayjs(初) : null));
  const [第几个, set第几个] = useState(0);
  const [开, set开] = useState(false);
  const 敲的 = useRef<string | null>(null); // 手敲了、还没收下的字
  const 收 = (d: dayjs.Dayjs | null) => { 敲的.current = null; set值(d); 定(d ? 成串(d) : null); };
  return (
    <div
      onInputCapture={(e: FormEvent) => {
        const 字 = (e.target as HTMLInputElement).value;
        // 删一个字又敲回原来的日期：日期框当没变、不再通知，这里自己认回来
        if (值 && 字 === 成串(值)) { 收(值); return set开(false); }
        敲的.current = 字;
        定(null);
      }}
      // 没收下的字日期框自己会留着（未来日期）：换一个新的空框
      onBlurCapture={() => { if (敲的.current !== null) { 收(null); set开(false); set第几个((n) => n + 1); } }}
    >
      <DatePicker
        key={第几个} aria-label="签约日期" className="proj-fu-full" value={值} disabledDate={是未来}
        // 静态弹框不在全站 ConfigProvider 里，中文要自己带
        locale={zhCN.DatePicker} popupAlign={面板让位} open={开} onOpenChange={set开}
        onChange={(d: unknown) => 收((d as dayjs.Dayjs | null) ?? null)}
        // 只认手敲出来的那一下；面板收起时日期框自己退回旧值也会通知，那个不算
        onCalendarChange={(d: unknown) => { const 日 = d as dayjs.Dayjs | null | undefined; if (日 && 成串(日) === 敲的.current && !是未来(日)) { 收(日); set开(false); } }}
      />
    </div>
  );
}

/**
 * 推进到订单缺签约日期时，在推进当场弹一个小框填日期再推（193，不让人跑回详情）。
 * 和 actions 里的 改项目节点 同名同参：调用方只换 import；其余错误、其余推进原样返回。
 * 只日期、不能是未来；取消 = 不推（回 取消推进话：再推一次，在弹出的框里填）。
 */
function 问签约日期(): Promise<string | null> {
  return new Promise((done) => {
    let 值: string | null = null;
    // isSilent 让 antd ActionButton 在 onOk 拒绝时只留住弹窗、不再向外抛未捕获的 Promise 拒绝
    const 项: ModalFuncProps & { isSilent: () => boolean } = {
      title: "推进到订单，先填签约日期",
      wrapClassName: "sign-date-wrap",
      okText: "填好并推进", cancelText: "先不推",
      isSilent: () => true,
      content: createElement("div", null,
        createElement(Typography.Paragraph, { type: "danger" }, "进了订单就不能再退回"),
        createElement(SignDateField, { 定: (日) => { 值 = 日; } })),
      onOk: () => { if (!值) { message.warning("先选签约日期"); return Promise.reject(new Error("先选签约日期")); } done(值); },
      onCancel: () => done(null),
    };
    Modal.confirm(项);
  });
}

export const 改项目节点: typeof 原改项目节点 = async (...a) => {
  const r = await 原改项目节点(...a);
  if (r && "error" in r && r.error === 进订单要签约日期话 && a[5] === undefined) {
    const 日 = await 问签约日期();
    if (日) return 原改项目节点(a[0], a[1], a[2], a[3], a[4], 日);
    return { ok: false as const, error: 取消推进话 }; // 232：弹窗里就能填，不再让人回详情
  }
  return r;
};
