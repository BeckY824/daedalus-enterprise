"use client";

/** 导入 = 箭头进托盘、导出 = 箭头出托盘（1.8 线性，T-1094）。全站就这一对，导入 / 导出的按钮都用它 */
import { 件 } from "@/components/icons/base";

const 托 = "M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4";
const 进 = /*#__PURE__*/ 件("io-in", `${托}M12 3v12M7 10l5 5 5-5`);
const 出 = /*#__PURE__*/ 件("io-out", `${托}M12 15V3M7 8l5-5 5 5`);

export const 导入图标 = () => <进 aria-hidden aria-label={undefined} />;
export const 导出图标 = () => <出 aria-hidden aria-label={undefined} />;
