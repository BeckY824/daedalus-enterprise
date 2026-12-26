"use client";
/**
 * 首页一行提示（E-926 一，Even E-928）：只给被暂停本人——回收次数满了，暂停接收新客户和分配，要直属上级确认后才恢复（没有直属上级写系统管理员）。
 * 数据在 lib/enterprise/recycle-cap.ts 我的回收暂停（首页加载时现算）；没暂停（null）不画。
 * 12-08 对稿：和「自动分配」同款状态胶囊（红点），胶囊上只留短句，全文收进 ⓘ 浮层，不再占整行
 */
import type { 回收暂停提示 } from "@/lib/enterprise/recycle-cap";
import { SchemeStatus } from "@/components/SchemeC";

export default function RecyclePauseLine({ 提示 }: { 提示: 回收暂停提示 | null | undefined }) {
  if (!提示) return null;
  const 期 = 提示.月 ? `${提示.月} 月` : "本月";
  const 话 = `${期}被系统收回 ${提示.次数} 次，已暂停接收新客户和分配，需${提示.由}确认后恢复`;
  return (
    <SchemeStatus tone="err" testid="home-recycle-pause" info={话}>
      {期}被系统收回 {提示.次数} 次 · 已暂停接收
    </SchemeStatus>
  );
}
