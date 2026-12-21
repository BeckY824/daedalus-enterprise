"use client";

import { useState } from "react";
import { Input, type InputProps } from "antd";
import { 比例格字, 比例格问题, 读比例格, type 比例格 } from "@/lib/project/rate-input";

/* 锚由调用处写在 RateInput 上。set-id-group: project.commission.floor project.commission.premium project.commission.person_floor project.commission.person_premium project.commission.person_amount */
/**
 * 提成比例的输入框（T-0745），业务线三套和按人设置共用。
 * 不用 antd InputNumber：它失焦时把 -5 压成 0、101 压成 100、12.345 四舍五入，认不出的字当清空，都没有提示。
 * 这里填错的字原样留着、框标红、旁边红字说原因；值交给父级（错的交原文字符串），父级据此把保存灰掉。↑ ↓ 照旧加减 1，不越过 0 和 100
 */
export default function RateInput({ value, 改, ...rest }: Omit<InputProps, "value" | "onChange" | "onBlur" | "onKeyDown" | "status" | "suffix"> & { value: 比例格; 改: (v: 比例格) => void }) {
  const [敲, set敲] = useState<string | null>(null); // 正在敲的字；失焦后按值显示
  const 错 = 比例格问题(value);
  return (
    <>
      <Input
        inputMode="decimal" autoComplete="off" {...rest} suffix="%"
        status={错 ? "error" : undefined} aria-invalid={错 ? true : undefined}
        value={敲 ?? 比例格字(value)}
        onChange={(e) => { set敲(e.target.value); 改(读比例格(e.target.value)); }}
        onBlur={() => set敲(null)}
        onKeyDown={(e) => {
          if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || 错 || e.nativeEvent.isComposing) return;
          e.preventDefault();
          set敲(null);
          改(读比例格(String(Math.min(100, Math.max(0, Math.round((Number(value ?? 0) + (e.key === "ArrowUp" ? 1 : -1)) * 100) / 100)))));
        }}
      />
      {错 && <span className="pu-err">{错}</span>}
    </>
  );
}
