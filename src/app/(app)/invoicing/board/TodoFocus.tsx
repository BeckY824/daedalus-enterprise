"use client";
/** 从消息点进来定到那一条（T-1237）：先滚到那一行闪一下，行上有打开右侧面板的钮再点它；不在待办里的停在那一组，说一句为什么 */
import { useEffect } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import type { 待办类 } from "@/lib/project/finance-board/board-todo";

export default function TodoFocus({ 类, id, 在, 页 = 1, 话, 去 }: { 类?: 待办类; id?: string; 在: boolean; 页?: number; 话?: string; 去?: string }) {
  useEffect(() => {
    if (在 && 页 > 1) document.querySelector<HTMLElement>(`#ftd-开票 .ant-pagination-item-${页}`)?.click();
    // 等翻页画完再找行
    const t = setTimeout(() => {
      const 行 = Array.from(document.querySelectorAll<HTMLElement>(类 === "开票" ? "#ftd-开票 [data-row-key]" : `[data-testid="ftd-${类}"] [data-testid="ftd-row"]`))
        // 手机上开票清单画成卡片，表格还在、只是藏着：只认看得见的那份
        .find((e) => e.getAttribute(类 === "开票" ? "data-row-key" : "data-id") === id && e.getClientRects().length > 0);
      // 定过就把地址里的 todo 去掉，刷新不再弹。state 传 null：Next 才会跟着改它记的地址
      const 址 = new URL(window.location.href);
      址.searchParams.delete("todo");
      window.history.replaceState(null, "", 址);
      const 到 = 行 ?? document.getElementById(`ftd-${类}`);
      到?.scrollIntoView?.({ block: 行 ? "center" : "start", behavior: "instant" });
      if (!行) return;
      // 挂属性不挂类名：面板一开这一行的 className 会被 React 重写。先摘再挂，同一行第二次也闪
      行.removeAttribute("data-ftd-flash");
      void 行.offsetWidth;
      行.setAttribute("data-ftd-flash", "");
      行.querySelector<HTMLElement>("button.ftd-open")?.click();
    }, 0);
    return () => clearTimeout(t);
    // 只在换了一条时定一次：办完刷新不再重新弹
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [类, id]);
  return 在 ? null : <div role="status" className="ftd-done ftd-gone">{话}{去 && <> <Link href={去}>去看这张单<LinkPending /></Link></>}</div>;
}
