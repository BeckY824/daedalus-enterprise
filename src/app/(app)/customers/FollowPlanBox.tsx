"use client";

import type { ReactNode } from "react";
import { Tooltip } from "antd";
import { InfoTip } from "@/components/SchemeC";

/**
 * 页头「跟进计划 N」按钮 + 旁边的 ⓘ（1215A-24：角标只数逾期和今天）。
 * 占位 = 数还没到时的隐形占位（带 ⓘ，数到了页头不跳）；收提示 = 窄屏按钮收成图标时的悬停全句。手机宽整个收起（15-cust-list-la-lb.css）
 */
export default function FollowPlanBox({ 占位, 收提示, children }: { 占位?: boolean; 收提示?: string; children: ReactNode }) {
  const 说明 = "只数逾期和今天到期的，之后的不在里面；含我负责项目的下一步";
  if (占位) return <span aria-hidden className="cust-head-follow-box cust-head-follow-ph">{children}<InfoTip text={说明} label="跟进计划角标" /></span>;
  return <span className="cust-head-follow-box"><Tooltip title={收提示}>{children}</Tooltip><InfoTip text={说明} label="跟进计划角标" testid="cust-head-follow-info" /></span>;
}
