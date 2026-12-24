"use client";

/** 导入 = 箭头进托盘、导出 = 箭头出托盘（1.8 线性，T-1094）。全站就这一对，导入 / 导出的按钮都用它 */
import Icon from "@ant-design/icons";

const 画 = (箭: string) => function 图() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
      <path d={箭} />
    </svg>
  );
};
const 进 = 画("M12 3v12M7 10l5 5 5-5");
const 出 = 画("M12 15V3M7 8l5-5 5 5");

export const 导入图标 = () => <Icon component={进} />;
export const 导出图标 = () => <Icon component={出} />;
