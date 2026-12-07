"use client";
/**
 * 首页一行提示（E-926 一，Even E-928）：只给被暂停本人——回收次数满了，暂停接收新客户和分配，要直属上级确认后才恢复（没有直属上级写系统管理员）。
 * 数据在 lib/enterprise/recycle-cap.ts 我的回收暂停（首页加载时现算）；没暂停（null）不画。样式借首页待办那一行
 */
import type { 回收暂停提示 } from "@/lib/enterprise/recycle-cap";

export default function RecyclePauseLine({ 提示 }: { 提示: 回收暂停提示 | null | undefined }) {
  if (!提示) return null;
  const 话 = `本月被系统收回 ${提示.次数} 次，已暂停接收新客户和分配，需${提示.由}确认后恢复`;
  return (
    <div className="home-cth-todo home-cth-todo-one" role="status" data-testid="home-recycle-pause">
      <span className="home-cth-todo-t" title={话}>{话}</span>
    </div>
  );
}
