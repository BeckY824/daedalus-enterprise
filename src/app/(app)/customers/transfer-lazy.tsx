"use client";
/** 批量转让框按需加载和预取（从 CustomersView.tsx 拆出） */
import { useEffect } from "react";
import dynamic from "next/dynamic";
import { 预取弹框 } from "@/components/dialog-host";

const 取转让框 = () => import("./TransferDialog");
export const TransferDialog = dynamic(取转让框, { ssr: false });
/** 勾了人、批量条一出来就去拿转让框和确认框的代码：点下去时多半已经到了 */
export function PrefetchOnPick() {
  useEffect(() => {
    void 取转让框().catch(() => {});
    预取弹框();
  }, []);
  return null;
}
