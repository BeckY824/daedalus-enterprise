"use client";

/** 手机上点开下拉不等弹层动画（T-1475：降速 4 倍时点开要三百多毫秒，几乎全花在动画上）；电脑宽不变。只包住要快开的那个控件 */
import type { ReactNode } from "react";
import { ConfigProvider } from "antd";

const 不动画 = { token: { motion: false } };

export default function QuickPopup({ 手机, children }: { 手机: boolean; children: ReactNode }) {
  return <ConfigProvider theme={手机 ? 不动画 : undefined}>{children}</ConfigProvider>;
}
