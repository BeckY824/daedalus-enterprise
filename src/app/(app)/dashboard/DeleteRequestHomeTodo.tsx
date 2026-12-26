"use client";
import { RightOutlined } from "@/components/icons";
import Link from "next/link";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import { LinkPending } from "@/components/NavProgress";
import { SchemeChip } from "@/components/SchemeC";

/** 首页待办「删除申请 N 条」（T-1025）：看得到处理页的人才有；没有不画。样子照历史留存划转那一行 */
export default function DeleteRequestHomeTodo({ 们 }: { 们: readonly { 申请人: string; 名: string }[] }) {
  if (!们.length) return null;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-delete-request" data-pill="legacy">
      <SchemeChip kind="warn">审核</SchemeChip>
      <span className="home-cth-todo-t">删除申请 {们.length} 条</span>
      <span className="home-cth-todo-s">{们[0].申请人} · {们[0].名}</span>
      <Link className="link-strong home-cth-todo-a" href="/delete-requests" onClick={() => 点开即读("删除申请")}>去处理 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
