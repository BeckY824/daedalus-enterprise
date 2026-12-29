"use client";
import Link from "next/link";
import { RightOutlined } from "@/components/icons";
import { LinkPending } from "@/components/NavProgress";
import { SchemeChip } from "@/components/SchemeC";

/** 首页要处理「N 位客户报了分错业务线」（T-0435）：0 条不画 */
export default function LineFixHomeTodo({ 数 }: { 数: number }) {
  if (!数) return null;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-line-fix" data-pill="legacy">
      <SchemeChip kind="warn">审核</SchemeChip>
      <span className="home-cth-todo-t">{数} 位客户报了分错业务线</span>
      <Link className="link-strong home-cth-todo-a" href="/line-fixes">去处理 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
