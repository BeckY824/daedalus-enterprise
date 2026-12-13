"use client";

import { useLineScope } from "@/lib/line-scope-client";

/** 页头上的只读小徽章（条线总管理看客户 / 项目 / 公海 / 复盘时，提醒自己现在看的是哪条线）；不是控件，不可点。手机宽放不下就换行，不裁 */
export default function LineScopeBadge() {
  const 线 = useLineScope();
  if (!线) return null;
  return <span className="line-scope-badge" data-testid="line-scope-badge">当前范围：{线}</span>;
}
