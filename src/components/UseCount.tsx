"use client";
import { useEffect, type DetailsHTMLAttributes } from "react";
import { 记一次使用 } from "@/lib/use-count-client";

/** 挂上就记一次「看了某页签 / 卡」（1215A-15，lib/use-count-client.ts；不渲染任何东西） */
export function UseCountMount({ 功能 }: { 功能: string }) {
  useEffect(() => { 记一次使用(功能); }, [功能]);
  return null;
}

/** 服务端组件里的折叠块（<details>）：展开时记一次；其余属性原样透传 */
export function UseCountDetails({ 功能, onToggle, ...rest }: { 功能: string } & DetailsHTMLAttributes<HTMLDetailsElement>) {
  return <details {...rest} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) 记一次使用(功能); onToggle?.(e); }} />;
}
