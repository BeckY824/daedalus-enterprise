"use client";
import { useState } from "react";
import Heat from "@/components/Heat";
import { smartTime, 有跨年 } from "@/lib/utils";

/** 「最近跟进」有上一年的日子会写全年份，列照公海、线索列表放宽（T-1857，T-1630 同款）；看到过一次就一直宽着，翻页时列序不来回跳 */
export function useLastFollowYear(rows: readonly { lastFollowAt: string | null }[]): boolean {
  const [跨年过, set跨年过] = useState(false);
  if (!跨年过 && 有跨年(rows.map((r) => r.lastFollowAt))) set跨年过(true);
  return 跨年过;
}

/** 客户列表「最近跟进」一格：企业版时间后面接最近那一条的一句，个人版前面摆冷热 */
export function 最近跟进格({ 企业, at, status, 一句 }: { 企业: boolean; at: string | null; status: string; 一句?: string }) {
  return 企业 ? (
    <span className="clamp-1 follow-cell">
      <span className="muted">{smartTime(at)}</span>
      {一句 ? <span className="follow-note"> · {一句}</span> : null}
    </span>
  ) : (
    <span className="heat-cell">
      <Heat at={at} status={status} />
      <span className="muted nowrap">{smartTime(at)}</span>
    </span>
  );
}
