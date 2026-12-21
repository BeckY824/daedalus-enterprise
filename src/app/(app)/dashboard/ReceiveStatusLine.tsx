"use client";
/**
 * 首页对话框旁的接收状态（T-0423，E-1141 第 4 条）：只读一句「正常接收线索 · 夜间 22:00–08:30 免打扰」，点进设置。
 * 数在 lib/enterprise/receive-calendar.ts 我的接收状态（首页加载时现算）；按人停表总开关没开 / 不能接收线索的人（null）不画。
 */
import Link from "next/link";
import type { 接收状态 } from "@/lib/enterprise/receive-calendar";
import { SchemeStatus } from "@/components/SchemeC";

export default function ReceiveStatusLine({ 状态 }: { 状态: 接收状态 | null | undefined }) {
  if (!状态) return null;
  return (
    <Link href="/settings?tab=profile" className="home-receive-status" data-testid="home-receive-status-link" aria-label={`${状态.短}，点击去接收设置`}>
      <SchemeStatus tone={状态.语气} testid="home-receive-status" info={状态.全}>{状态.短}</SchemeStatus>
    </Link>
  );
}
