"use client";
import { RightOutlined } from "@/components/icons";
import Link from "next/link";
import { 点开即读 } from "@/lib/enterprise/notice-seen";
import { LinkPending } from "@/components/NavProgress";
import { SchemeChip } from "@/components/SchemeC";
import type { 划转行 } from "../projects/LegacyTransfer";

/** 首页待办「历史留存划转待审核 N 条」（T-0219）：我能审的才有，去审核页批；没有不画 */
export default function LegacyTransferHomeTodo({ 们 }: { 们: readonly 划转行[] }) {
  if (!们.length) return null;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-legacy-transfer" data-pill="legacy">
      <SchemeChip kind="warn">审核</SchemeChip>
      <span className="home-cth-todo-t">历史留存划转 {们.length} 条</span>
      <span className="home-cth-todo-s">{们[0].申请人} · {们[0].项目名}</span>
      <Link className="link-strong home-cth-todo-a" href="/pool/approvals" onClick={() => 点开即读("划转审核")}>去审核 <RightOutlined aria-hidden /><LinkPending /></Link>
    </div>
  );
}
