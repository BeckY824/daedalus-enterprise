"use client";

import dynamic from "next/dynamic";

/**
 * (app)/layout 上挂的补画像建议 Host 的懒加载壳：Host 本体（接信号、取建议、回执恢复）不进每个页面的首屏 JS，
 * 页面水合后再单独拉一个 chunk（速度闸门 A：首页首屏 JS，12-02 PR #596 红了 7 KB 就是它）。
 * 信号（保存沟通后才发）和回执恢复（进项目页）都在水合之后，晚几十毫秒挂上不丢。
 */
const Host = dynamic(() => import("@/components/ProfileSuggestHost").catch(() => ({ default: () => null })), { ssr: false });

export default function ProfileSuggestLazy() {
  return <Host />;
}
