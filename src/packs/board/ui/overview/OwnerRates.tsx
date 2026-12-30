"use client";

import type { ReactNode } from "react";
import { 转化率字 } from "@/packs/board/ui/overview/funnel";
import type { 人行一段 } from "@/packs/board/ui/overview/project-stats";
import type { 率 } from "@/lib/enterprise/response-rates";

/** 按人三个率（T-0865）：只展示，不给排序。算法放在「按负责人」标题旁的说明里（data-tip 只在字被截时才浮，看不到） */
const 少样本 = 5;
const 率们 = [
  ["首通", "首通响应率", "首通", "只算分配给本人的线索，回复时限没到的不算：这一段里本人在回复时限内记过沟通的比例，请假、暂停、不接收的时间不计时"],
  ["有效", "有效沟通响应率", "有效", "只算分配给本人的线索，回复时限没到的不算：同一批里本人在回复时限内记过有效沟通的比例"],
  ["转化", "转化率", "转化", "这一段新建、现在由本人负责的线索项目里，转成商机项目的比例"],
] as const;

/** 标题旁说明里的三行 */
export const 三率说明 = 率们.map(([, 名, , 说]) => `${名}：${说}`).join("\n");

const 写率 = (r?: 率) => (!r || r.分母 < 少样本 ? <span className="muted">数太少</span> : 转化率字(r.分子 / r.分母));

export const 三率列们 = 率们.map(([键, 名]) => ({
  title: 名,
  key: 名,
  width: 88,
  align: "right" as const,
  render: (_: unknown, r: 人行一段) => 写率(r.三率?.[键]),
}));

/** 窄屏：名字下面带三行小字；宽屏原样返回名字列 */
export function 三率小字<列 extends { render: (v: string, r: { id: string }) => ReactNode }>(名列: 列, 窄: boolean) {
  if (!窄) return 名列;
  return {
    ...名列,
    ellipsis: false,
    render: (v: string, r: 人行一段) => (
      <>
        {名列.render(v, r)}
        {率们.map(([键, , 短]) => <div key={键} className="muted nowrap">{短} {写率(r.三率?.[键])}</div>)}
      </>
    ),
  };
}
