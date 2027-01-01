"use client";
/** 分错业务线确认页（T-0435）：一行一位客户 */
import { useState } from "react";
import Link from "next/link";
import { Button, Card } from "antd";
import { LinkPending } from "@/components/NavProgress";
import BackToList from "@/components/BackToList";
import ApproveNote from "@/components/ApproveNote";
import EmptyBlock from "@/components/EmptyBlock";
import { PageHead } from "@/components/ui";
import { useLineFixActs } from "@/components/LineFixActs";
import { smartTime } from "@/lib/utils";
import type { 分错线行 } from "@/lib/enterprise/line-fix";

export default function LineFixesView({ 行们 }: { 行们: 分错线行[] }) {
  const [收了, set收了] = useState<readonly string[]>([]);
  const [附言, set附言] = useState<Record<string, string>>({});
  const 处理 = useLineFixActs((id) => set收了((们) => [...们, id]));
  const 列 = 行们.filter((r) => !收了.includes(r.id));
  return (
    <div className="wmod-page">
      {处理.框}
      <PageHead 返回={<BackToList 不看最近 />} title="分错业务线" />
      <Card className="obj-card wmod" title="等确认">
        {!列.length ? <EmptyBlock title="没有等确认的" /> : 列.map((r) => (
          <div key={r.id} className="obj-row lfx-row" data-req={r.id}>
            <div className="obj-main">
              <span className="obj-ell">{r.能打开 ? <Link className="link-strong" href={`/customers/${r.customerId}`}>{r.客户名}<LinkPending /></Link> : r.客户名}</span>
              <span className="obj-full">{r.编号 ? `NO.${r.编号} · ` : ""}{r.现线} → {r.去线} · {r.理由}</span>
              <span className="obj-full obj-mut">{`${r.提交人} 提交于 ${smartTime(new Date(r.提交时刻).toISOString())}`}</span>
            </div>
            {r.能处理 && 处理.能办 && (
              <div className="obj-btns">
                <ApproveNote 值={附言[r.id] ?? ""} 改={(v) => set附言((们) => ({ ...们, [r.id]: v }))} />
                <Button type="primary" onClick={() => 处理.同意(r, 附言[r.id])}>同意</Button>
                <Button onClick={() => 处理.退回(r)}>退回</Button>
              </div>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}
