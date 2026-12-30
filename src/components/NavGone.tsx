"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useBusiness } from "@/lib/business-client";
import { useNavGo } from "@/lib/nav-pending";
import { 留落地话 } from "@/lib/landing-note";
import { 左栏回来的根, 忘导航, 送回地址 } from "@/lib/list-return";
import { 正在离开 } from "@/lib/leaving";

/**
 * 包在「打不开」的页外面（404、教练范围外）。点左栏回到上次那条、它已经删了 / 转走 / 看不到了（T-0903 第 5 条）：
 * 不停在这页，换到这一项的列表、说一句，并忘掉那条。只说看不到了，不说现在归谁、在不在公海。
 * 用 replace：后退不会再撞回来。别的路进来的（链接、通知）照旧看见这页，只是不记成「上次」
 */
export default function NavGone({ children }: { children?: ReactNode }) {
  const pathname = usePathname() ?? "";
  const { customer } = useBusiness();
  const 跳 = useNavGo();
  const [去] = useState(() => {
    const 根 = typeof window === "undefined" ? null : 左栏回来的根(pathname);
    // 刚办完、自己正要跳走（lib/leaving.ts）：跳去哪、留哪句话归办的那一处，这里不插手
    if (!根 || 根 === pathname || 正在离开(pathname)) return null;
    return 送回地址(根);
  });
  useEffect(() => {
    忘导航(pathname);
    if (!去) return;
    留落地话(去, pathname.startsWith("/projects/") ? "刚才那个项目现在看不到了" : pathname.startsWith("/customers/") ? `刚才那位${customer}现在看不到了` : "刚才那一页现在看不到了");
    跳.replace(去);
    // 只在进来那一下
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return 去 ? null : children;
}
