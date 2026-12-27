"use client";

/** 导入试跑报告的丢掉钮（从 EnterpriseImportReport 原样搬出，行为不变）；撤回 / 恢复在 EnterpriseImportConfirms */
import { Button } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import type { 做的结果 } from "@/lib/confirm-result";
import { WhyOff } from "@/components/SchemeC";

export function 丢报告钮({ 写挡, 忙, 丢掉 }: { 写挡: string | null | undefined; 忙: string | null; 丢掉: () => 做的结果 | Promise<做的结果> }) {
  return (
    <WhyOff why={写挡}><InlineConfirm 问="只删这份报告，什么都没写进去" 是="不要了" 开={写挡 || 忙 ? false : undefined} 做={() => 丢掉()}>
      <Button type="text" danger disabled={!!忙 || !!写挡} loading={忙 === "丢掉"}>
        不要这次试跑
      </Button>
    </InlineConfirm></WhyOff>
  );
}
