"use client";
import { RightOutlined } from "@/components/icons";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { SchemeChip } from "@/components/SchemeC";

/** 首页待办「有 N 位客户名称待补」（T-1457）：0 位不画；不算逾期。样子照删除申请那一行 */
export default function NameTodoHomeTodo({ 数, 去 }: { 数: number; 去: string }) {
  if (!数) return null;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-name-todo" data-pill="legacy">
      <SchemeChip kind="warn">待补</SchemeChip>
      <span className="home-cth-todo-t">有 {数} 位客户名称待补</span>
      <Link className="link-strong home-cth-todo-a" href={去}>去补 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
