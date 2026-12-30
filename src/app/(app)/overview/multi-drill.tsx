"use client";

/**
 * 复盘页「看谁」多选时的钻取（T-1765）：项目、线索、公海名单只认一个负责人，点进去数对不上，所以不做成链接，数字照显示；
 * 复盘页自己认多个人，链接带上这次选的那几样。多位 = 带人用的地址串（board-pick.ts 多位串），没有 = 没多选，链接照旧。
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { RightOutlined } from "@/components/icons";
import { 停链 } from "@/components/StopLink";

/** 文字链接（带右箭头）：多选时只剩文字 */
export function 钻链({ 多位, href, className, children }: { 多位?: string; href: string; className: string; children: ReactNode }) {
  if (多位) return <停链>{children}</停链>;
  return <Link href={href} className={className}>{children} <RightOutlined aria-hidden /></Link>;
}

/** 数字卡：去名单的停掉，去复盘页任务页签的带上人；卡点页签不跟「看谁」走，照旧 */
export function 钻格<T extends { 去?: string }>(格: T, 多位?: string): T & { 停?: boolean } {
  if (!多位 || !格.去) return 格;
  if (/^\/(projects|leads|pool)\b/.test(格.去)) return { ...格, 去: undefined, 停: true };
  return 格.去.startsWith("/overview?tab=todo") ? { ...格, 去: `${格.去}&${多位}` } : 格;
}
