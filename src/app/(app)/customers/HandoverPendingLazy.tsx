"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { 取改接手人候选 } from "./handover-pick-actions";

/**
 * 待交接条按需加载（客户列表首屏 JS 压线 850 KB）：条只在有待办交接时才画，组件本体不进首屏包。
 * 页面（服务端）不能直接写 ssr:false，所以放在这个客户端壳里；没有交接时组件自己返回 null，loading 也是 null，不占位、不跳布局。
 */
const HandoverPending = dynamic(() => import("./HandoverPending"), { ssr: false, loading: () => null });
const HandoverGone = dynamic(() => import("./HandoverGoneNote"), { ssr: false, loading: () => null });
/** 「改接手人」下拉的同线名单：服务端动作在这里接上（页面是服务端组件，两处挂条的地方都走这一个壳） */
export default function HandoverPendingLazy(p: Omit<ComponentProps<typeof HandoverPending>, "取候选" | "直达" | "直达有">) {
  // 消息链接带的 handover=1（T-1574）。看参数变化、不听 dl:link-focus：那个事件只有消息页发，首页、铃铛在本页再点也要展开。
  // 读在这层壳里：单测直接画条本体，它们的 next/navigation 替身里没有 useSearchParams
  const 值 = useSearchParams()?.get("handover");
  const 审 = 值 === "review", 直达 = 审 || 值 === "1"; // review = 从「等你审核」的消息来（T-1752）
  // 带参数进来、一笔等我的都没有：记下来说一句为什么（T-1720）。参数马上会被去掉，所以要记在状态里；不带参数不载这块、不查库
  const [落空, set落空] = useState<"没有" | "要说" | "知道了">("没有");
  const [说审, set说审] = useState(false); // 参数用过就去掉，是哪一种要记下来；去掉之后照记下的那种算，不然那句会被另一种「等我的」顶掉
  const 有等我的 = (直达 ? 审 : 说审) ? !!p.审核?.等我审核.length : p.等我确认.length > 0;
  const 要说 = 直达 && !有等我的;
  // 同一页里再点一次消息（参数重新出现）照样再说
  if (要说 && (落空 === "没有" || 说审 !== 审)) { set落空("要说"); set说审(审); }
  // 又来了等我确认的：这句作废，办完新的那笔不再冒出来
  if (落空 !== "没有" && (有等我的 || (!直达 && 落空 === "知道了"))) set落空("没有");
  return (
    <>
      {落空 === "要说" && !有等我的 && <HandoverGone key={说审 ? "审" : "接"} 审={说审} 关={() => set落空("知道了")} />}
      <HandoverPending {...p} 直达={直达} 直达有={有等我的} 取候选={取改接手人候选} />
    </>
  );
}
