/** 渠道列表「余额」一列（T-1135）。多币种一行一个；低于提醒线标红加「余额低」；没录过充值写「—」 */
import type { ReactNode } from "react";
import { Tag, Tooltip } from "antd";
import type { 列 } from "@/components/DataList";
import { 合计文字 } from "@/lib/currency";
import type { 余额格 } from "@/packs/channels/ui/channel-row";

export function 余额列<T extends { 余额?: 余额格[] }>(本位币: string, 无: ReactNode, 无统计: (r: T) => boolean): 列<T> {
  const 本位 = (r: T) => (无统计(r) ? undefined : r.余额?.find((x) => x.币种 === 本位币)?.合计) ?? -Infinity;
  return {
    title: <Tooltip title="充值合计 − 消耗合计，只减第一笔充值那天起的消耗"><span className="nowrap">余额</span></Tooltip>,
    列名: "余额", key: "余额", width: 150, 最小宽: 130, align: "right", 默认态按宽收: true,
    sorter: (a, b) => (本位(a) === 本位(b) ? 0 : 本位(a) - 本位(b)),
    render: (_: unknown, r: T) => (无统计(r) || !r.余额?.length ? 无 : (
      <span className="chan-num-money">
        {r.余额.map((x) => (
          <span key={x.币种} className="nowrap" style={{ display: "block" }}>
            <span className="chan-num" style={x.低 ? { color: "var(--danger)" } : undefined}>{合计文字([x], 本位币)}</span>
            {x.低 && <Tag color="error" style={{ marginInlineStart: 6, marginInlineEnd: 0 }}>余额低</Tag>}
          </span>
        ))}
      </span>
    )),
  };
}
