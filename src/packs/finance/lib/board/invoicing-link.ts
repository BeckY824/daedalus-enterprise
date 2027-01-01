/**
 * 发给财务的待办直达财务页对应页签（T-1056 界面 18）。进不进得了财务页用左栏同一处判（能进开票名单）；
 * 进不了的人、财务板块关着时链接逐字不变。同一批收件人分两拨发，去重键是按人记的，可以同一个。
 */
import { 能进开票名单 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

export type 财务页签 = "待办" | "开票";

export function 按财务页分(org: 组织 | null, 收: readonly string[], 原链: string, 页签: 财务页签, 目标?: string): { 直达: boolean; 人们: string[]; link: string }[] {
  const 能 = 财务板块开着() ? 收.filter((id) => 能进开票名单(id, org)) : [];
  const 不能 = 收.filter((id) => !能.includes(id));
  return [
    { 直达: true, 人们: 能, link: 目标 ? `/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(目标)}` : `/invoicing?tab=${encodeURIComponent(页签)}` },
    { 直达: false, 人们: 不能, link: 原链 },
  ].filter((x) => x.人们.length > 0);
}
