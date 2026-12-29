"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";
import { 取改接手人候选 } from "./handover-pick-actions";

/**
 * 待交接条按需加载（客户列表首屏 JS 压线 850 KB）：条只在有待办交接时才画，组件本体不进首屏包。
 * 页面（服务端）不能直接写 ssr:false，所以放在这个客户端壳里；没有交接时组件自己返回 null，loading 也是 null，不占位、不跳布局。
 */
const HandoverPending = dynamic(() => import("./HandoverPending"), { ssr: false, loading: () => null });
/** 「改接手人」下拉的同线名单：服务端动作在这里接上（页面是服务端组件，两处挂条的地方都走这一个壳） */
export default function HandoverPendingLazy(p: Omit<ComponentProps<typeof HandoverPending>, "取候选" | "直达">) {
  // 消息链接带的 handover=1（T-1574）。看参数变化、不听 dl:link-focus：那个事件只有消息页发，首页、铃铛在本页再点也要展开。
  // 读在这层壳里：单测直接画条本体，它们的 next/navigation 替身里没有 useSearchParams
  const 直达 = useSearchParams()?.get("handover") === "1";
  return <HandoverPending {...p} 直达={直达} 取候选={取改接手人候选} />;
}
