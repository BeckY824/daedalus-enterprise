"use client";

import { createElement } from "react";
import { Modal, message, type ModalFuncProps } from "antd";
import dayjs from "dayjs";
import DatePicker from "@/components/BusinessDatePicker";
import { 进订单要签约日期话, 取消推进话 } from "@/lib/project/sign-date";
import { 改项目节点 as 原改项目节点 } from "./actions";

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
      okText: "填好并推进", cancelText: "先不推",
      isSilent: () => true,
      content: createElement(DatePicker, {
        "aria-label": "签约日期", style: { width: "100%" }, disabledDate: (x: dayjs.Dayjs) => x.isAfter(dayjs(), "day"),
        onChange: (d: unknown) => { 值 = d ? (d as dayjs.Dayjs).format("YYYY-MM-DD") : null; },
      }),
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
