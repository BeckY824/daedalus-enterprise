"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { 取改接手人候选 } from "./handover-pick-actions";

/**
 * 待交接条按需加载（客户列表首屏 JS 压线 850 KB）：条只在有待办交接时才画，组件本体不进首屏包。
 * 页面（服务端）不能直接写 ssr:false，所以放在这个客户端壳里；没有交接时组件自己返回 null，loading 也是 null，不占位、不跳布局。
 */
const HandoverPending = dynamic(() => import("./HandoverPending"), { ssr: false, loading: () => null });
/** 「改接手人」下拉的同线名单：服务端动作在这里接上（页面是服务端组件，两处挂条的地方都走这一个壳） */
export default function HandoverPendingLazy(p: Omit<ComponentProps<typeof HandoverPending>, "取候选">) {
  return <HandoverPending {...p} 取候选={取改接手人候选} />;
}
