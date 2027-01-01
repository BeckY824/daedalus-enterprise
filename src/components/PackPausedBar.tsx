"use client";
/** 停付费（T-1813）：归停着的包的整页，正文顶上一行说明。没停时什么都不画 */
import { usePathname } from "next/navigation";
import { SchemeBar } from "@/components/SchemeC";
import { 页面停着 } from "@/lib/pack-keys";
import { 停用话 } from "@/lib/packs-off";

export default function PackPausedBar() {
  const 包 = 页面停着(usePathname() ?? "");
  if (!包) return null;
  return (
    <div className="sc-bar-multi">
      <SchemeBar kind="warn" label="已停用" testid="pack-paused-bar">{停用话(包)}</SchemeBar>
    </div>
  );
}
