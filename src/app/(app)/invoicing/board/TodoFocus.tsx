"use client";
/** 从消息点进来定到那一条（T-1237）：行上有打开右侧面板的钮就点它，没有面板的类滚到那一行闪一下；不在待办里的只说一句为什么 */
import { useEffect } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import type { 待办类 } from "@/lib/project/finance-board/board-todo";

export default function TodoFocus({ 类, id, 在, 页 = 1, 话, 去 }: { 类?: 待办类; id?: string; 在: boolean; 页?: number; 话?: string; 去?: string }) {
  useEffect(() => {
    if (!在) return;
    if (页 > 1) document.querySelector<HTMLElement>(`#ftd-开票 .ant-pagination-item-${页}`)?.click();
    // 等翻页画完再找行
    const t = setTimeout(() => {
      const 行 = Array.from(document.querySelectorAll<HTMLElement>(类 === "开票" ? "#ftd-开票 [data-row-key]" : `[data-testid="ftd-${类}"] [data-testid="ftd-row"]`))
        .find((e) => e.getAttribute(类 === "开票" ? "data-row-key" : "data-id") === id);
      // 定过就把地址里的 todo 去掉，刷新不再弹。state 传 null：Next 才会跟着改它记的地址
      const 址 = new URL(window.location.href);
      址.searchParams.delete("todo");
      window.history.replaceState(null, "", 址);
      const 开 = 行?.querySelector<HTMLElement>("button.ftd-open");
      if (开) return 开.click();
      const 到 = 行 ?? document.getElementById(`ftd-${类}`);
      到?.scrollIntoView?.({ block: "center" });
      到?.classList.add("ftd-flash");
    }, 0);
    return () => clearTimeout(t);
    // 只在换了一条时定一次：办完刷新不再重新弹
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [类, id]);
  return 在 ? null : <div role="status" className="ftd-done">{话}{去 && <> <Link href={去}>去看这张单<LinkPending /></Link></>}</div>;
}
