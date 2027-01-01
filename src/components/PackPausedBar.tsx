"use client";
/** 停付费（T-1813）：归停着的包的整页，正文顶上一行说明。没停时什么都不画 */
import { usePathname } from "next/navigation";
import { SchemeBar } from "@/components/SchemeC";
import { 页面停着 } from "@/lib/pack-keys";
import { 停用话 } from "@/lib/packs-off";
import type { 包名 } from "@/lib/pack-slots";

export default function PackPausedBar() {
  const 包 = 页面停着(usePathname() ?? "");
  if (!包) return null;
  return <停用行 包={包} testid="pack-paused-bar" />;
}

/** 停用的那一行：整页顶上和项目详情的卡上面同一个样子 */
export function 停用行({ 包, testid }: { 包: 包名; testid: string }) {
  return (
    <div className="sc-bar-multi">
      <SchemeBar kind="warn" label="已停用" testid={testid}>{停用话(包)}</SchemeBar>
    </div>
  );
}
