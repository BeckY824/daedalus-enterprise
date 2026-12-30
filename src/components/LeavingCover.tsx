"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { 正在离开, 收起离开, 盖多久 } from "@/lib/leaving";

/** 包在 404 页外面（lib/leaving.ts）：刚办完、正要跳走时只写「正在返回」；一直没跳走就照常显示 404 */
export default function LeavingCover({ children }: { children?: ReactNode }) {
  const pathname = usePathname() ?? "";
  const [盖, set盖] = useState(() => 正在离开(pathname));
  useEffect(() => {
    if (!盖) return;
    const 到点 = setTimeout(() => set盖(false), 盖多久);
    return () => { clearTimeout(到点); 收起离开(); };
  }, [盖]);
  return 盖 ? <div className="muted" role="status" style={{ padding: 48, textAlign: "center" }}>正在返回</div> : children;
}
