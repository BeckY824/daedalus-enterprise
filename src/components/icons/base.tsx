"use client";

/**
 * 全站线条图标的底子：24 格画布、线宽 1.8、圆头圆角、不填实、颜色跟字走。
 * 外层用 antd 的 Icon，className / style / spin / rotate / aria-label / onClick 和 anticon 类名与 @ant-design/icons 一致。
 * 业务代码只从 "@/components/icons" 引（tests/icons-guard.test.ts 守）
 */
import { forwardRef, type ComponentProps } from "react";
import Icon from "@ant-design/icons";

export type 图标属性 = Omit<ComponentProps<typeof Icon>, "component" | "ref">;
export type 画法 = { 名: string; d: string; 实: boolean };

export const 线 = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const 实心 = { fill: "currentColor", fillRule: "evenodd", stroke: "none" } as const;

/** 整个图标只用一条 path；实 = 填实（只给表示「已选 / 已完成」的） */
export function 件(名: string, d: string, 实 = false) {
  // Icon 把外层类名也传给 svg：不接，否则转圈的内外各转一层，快一倍
  const 图 = ({ className: _类, ...p }: { className?: string }) => (
    <svg {...p} viewBox="0 0 24 24" data-icon={名}>
      <path d={d} {...(实 ? 实心 : 线)} />
    </svg>
  );
  const C = forwardRef<HTMLSpanElement, 图标属性>(function 图标({ className, spin, ...rest }, ref) {
    return <Icon ref={ref} component={图} aria-label={名} {...rest} spin={spin || 名 === "loading"} className={className ? `anticon-${名} ${className}` : `anticon-${名}`} />;
  });
  return Object.assign(C, { 画: { 名, d, 实 } as 画法 });
}
