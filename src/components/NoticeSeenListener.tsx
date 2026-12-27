"use client";
/** 首页提醒条、待办抽屉、邀请条点开某件事（lib/enterprise/notice-seen.ts 点开即读）→ 标那条消息已读；真标掉了发一次数据失效事件 */
import { useEffect } from "react";
import { 看过消息 } from "@/app/(app)/notice-seen-actions";
import { 看过事件, type 看过详情 } from "@/lib/enterprise/notice-seen";
import { 数据失效事件 } from "@/lib/page-fresh";

export default function NoticeSeenListener() {
  useEffect(() => {
    const 听 = (e: Event) => {
      const { 种, 编号 } = (e as CustomEvent<看过详情>).detail;
      // 排到点开触发的跳转之后再发：动作还没回来就开始跳转的话，Next 会丢掉它的回执，失效事件发不出来；也不挡跳转
      setTimeout(() => {
        看过消息(种, 编号).then((标了) => { if (标了) window.dispatchEvent(new Event(数据失效事件)); }).catch(() => {});
      }, 0);
    };
    window.addEventListener(看过事件, 听);
    return () => window.removeEventListener(看过事件, 听);
  }, []);
  return null;
}
