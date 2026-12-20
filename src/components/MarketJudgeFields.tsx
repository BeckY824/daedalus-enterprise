"use client";

/**
 * 市场成员建线索（E-951，Even 12-18 改）：不再摆「这条合不合格」「不合格后」，只在分配方式选了「终止」时多摆一格「终止原因」（必填）。
 * 建档向导、首页 AI 新线索卡共用；只在开关开着且当前用户是市场成员时才摆（调用方判），否则调用方不渲染、界面和原来一样。
 * 返回格的清单，由调用方放进自己的格容器（向导的 .cr-field、卡片的 Field），样式沿用调用方的，一行放不下由容器省略号。
 */
import type { ReactNode } from "react";
import { Input } from "antd";
import { 终止确认话 } from "@/lib/enterprise/market-judge-core";
import type { 判定稿 } from "@/lib/enterprise/market-judge-ui";

export type 判定格 = { key: "原因"; label: string; 必填: boolean; el: ReactNode; 注?: string };

export function 判定格们(稿: 判定稿 | null | undefined, 改: (n: 判定稿) => void, o: { size?: "small" | "middle"; 状态?: "error"; 窄?: boolean } = {}): 判定格[] {
  if (稿?.去向 !== "终止") return [];
  const 宽类 = o.窄 ? "mj-field mj-field-narrow" : "mj-field";
  return [{
    key: "原因", label: "终止原因", 必填: true,
    el: <Input size={o.size} status={o.状态} className={宽类} aria-label="终止原因" data-testid="market-judge-reason" maxLength={200} placeholder="为什么终止（只是先放一放请选暂不分配）" value={稿.原因 ?? ""} onChange={(e) => 改({ ...稿, 原因: e.target.value })} />,
    注: 终止确认话,
  }];
}
