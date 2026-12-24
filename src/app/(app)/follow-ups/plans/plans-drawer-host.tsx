"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { 要开回抽屉, 忘抽屉回程, type 抽屉回程 } from "@/lib/drawer-return";

export const PlansDrawer = dynamic(() => import("./PlansDrawer"), { ssr: false });

/** 客户页的「跟进计划」抽屉开合；从抽屉点进客户，回到这张列表时开回原样，只开这一次（T-1071） */
export function usePlansDrawer() {
  const [计划开着, set计划开着] = useState(false), [计划挂过, set计划挂过] = useState(false);
  const [抽屉回, set抽屉回] = useState<抽屉回程 | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const 回 = 要开回抽屉(window.location.pathname);
      if (回) { 忘抽屉回程(); set抽屉回(回); set计划挂过(true); set计划开着(true); }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  return { 计划开着, set计划开着, 计划挂过, set计划挂过, 抽屉回, set抽屉回 };
}
