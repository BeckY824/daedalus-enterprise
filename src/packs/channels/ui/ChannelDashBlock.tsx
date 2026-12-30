"use client";
/** 渠道看板那一块：总览看板，下面跟「创建人成交」表（T-1477）；两张表同一份渠道和同一个时间档 */
import type { ComponentProps } from "react";
import ChannelDash from "@/packs/channels/ui/ChannelDash";
import CreatorDeals from "@/packs/channels/ui/CreatorDeals";
import type { 创成底 } from "@/packs/channels/lib/creator-deals";

export { 百分, 时段字 } from "@/packs/channels/ui/ChannelDash";

export default function ChannelDashBlock({ 创成, ...p }: ComponentProps<typeof ChannelDash> & { 创成?: 创成底 | null }) {
  return (
    <>
      <ChannelDash {...p} />
      {创成 && <CreatorDeals 底={创成} 期={p.期 ?? "全部"} 渠道们={p.渠道们} 换着={p.换着} />}
    </>
  );
}
