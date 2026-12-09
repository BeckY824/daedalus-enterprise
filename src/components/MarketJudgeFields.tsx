"use client";

/**
 * 市场判定（E-951）的几格：「这条合不合格」、不合格后的去向、终止原因。建档向导、首页 AI 新线索卡共用；
 * 只在开关开着且当前用户是市场成员时才摆（调用方判），否则调用方不渲染、界面和原来一样。
 * 返回格的清单，由调用方放进自己的格容器（向导的 .cr-field、卡片的 Field），样式沿用调用方的，一行放不下由容器省略号。
 */
import type { ReactNode } from "react";
import { Input, Select } from "antd";
import { 判合格, 判不合格 } from "@/lib/enterprise/market-judge-core";
import type { 判定稿 } from "@/lib/enterprise/market-judge-ui";

export type 判定格 = { key: "结论" | "去向" | "原因"; label: string; 必填: boolean; el: ReactNode; 注?: string };

export function 判定格们(稿: 判定稿 | null | undefined, 改: (n: 判定稿) => void, o: { size?: "small" | "middle"; 状态?: "error"; 窄?: boolean } = {}): 判定格[] {
  const 宽类 = o.窄 ? "mj-field mj-field-narrow" : "mj-field";
  const 格们: 判定格[] = [{
    key: "结论", label: "这条合不合格", 必填: true,
    el: (
      <Select size={o.size} status={o.状态} className={宽类} aria-label="这条合不合格" data-testid="market-judge-verdict" placeholder="选合格或不合格"
        value={稿?.结论}
        options={[{ value: 判合格, label: "合格" }, { value: 判不合格, label: "不合格" }]}
        onChange={(v: typeof 判合格 | typeof 判不合格) => 改({ ...稿, 结论: v, ...(v === 判合格 ? { 去向: undefined, 原因: undefined } : {}) })} />
    ),
    注: 稿?.结论 === 判合格 ? "合格：下面照常选指定分配或自动分配" : 稿?.结论 === 判不合格 ? "不合格：二选一，转潜客培育或终止" : "市场判定，和销售之后验证的有效 / 无效分开算",
  }];
  if (稿?.结论 === 判不合格) {
    格们.push({
      key: "去向", label: "不合格后", 必填: true,
      el: (
        <Select size={o.size} status={o.状态} className={宽类} aria-label="不合格后去向" data-testid="market-judge-route" placeholder="选潜客培育或终止"
          value={稿.去向}
          options={[{ value: "潜客培育", label: "潜客培育" }, { value: "终止", label: "终止" }]}
          onChange={(v: "潜客培育" | "终止") => 改({ ...稿, 去向: v, ...(v === "潜客培育" ? { 原因: undefined } : {}) })} />
      ),
      注: 稿.去向 === "潜客培育" ? "暂不分配，下一步必填（写培育计划）" : 稿.去向 === "终止" ? "按线索流失终止，原因必填" : undefined,
    });
    if (稿.去向 === "终止") {
      格们.push({
        key: "原因", label: "终止原因", 必填: true,
        el: <Input size={o.size} status={o.状态} className={宽类} aria-label="终止原因" data-testid="market-judge-reason" maxLength={200} placeholder="为什么终止" value={稿.原因 ?? ""} onChange={(e) => 改({ ...稿, 原因: e.target.value })} />,
      });
    }
  }
  return 格们;
}
