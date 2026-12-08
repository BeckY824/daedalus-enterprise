"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { App, Button, Empty, Tag } from "antd";
import { PageHead } from "@/components/ui";
import { LinkPending } from "@/components/NavProgress";
import { 入站状态名, type 入站状态 } from "@/lib/enterprise/inbound-ingest";
import type { 入站行 } from "@/lib/enterprise/feishu-inbox";
import { 处理飞书入站 } from "./actions";

/** 一行一条：单元格一行省略号，悬停看全；空值「—」；窄屏横向滚动不撑破页面 */
const 省略 = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const 滚动 = { overflowX: "auto" } as const;
const 表样式 = { width: "100%", tableLayout: "fixed", minWidth: 760 } as const;
const 列宽 = (w: number) => ({ width: w }) as const;
const 时间文 = (iso: string) =>
  new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date(iso));

export default function FeishuInboxView({ 行们 }: { 行们: 入站行[] }) {
  const { message } = App.useApp();
  const [忙, 开始] = useTransition();
  const [本地, 设本地] = useState(行们);
  const 点 = (id: string, 动作: "忽略" | "已看") =>
    开始(async () => {
      const r = await 处理飞书入站(id, 动作);
      if (!r.ok) return void message.error(r.error);
      设本地((旧) => (动作 === "忽略" ? 旧.filter((x) => x.id !== id) : 旧.map((x) => (x.id === id ? { ...x, 状态: "seen" } : x))));
    });
  return (
    <div>
      <PageHead title="飞书消息待确认" subtitle="机器人收到的消息。这里只看和标记，不会写成跟进或客户记录。" />
      {本地.length === 0 ? (
        <Empty description="暂无待确认的飞书消息" />
      ) : (
        <div style={滚动}>
          <table className="org-field-perm" style={表样式}>
            <thead>
              <tr>
                <th style={列宽(140)}>发送人</th>
                <th style={列宽(130)}>时间</th>
                <th>内容摘要</th>
                <th style={列宽(170)}>客户 / 项目</th>
                <th style={列宽(90)}>状态</th>
                <th style={列宽(160)}>操作</th>
              </tr>
            </thead>
            <tbody>
              {本地.map((r) => (
                <tr key={r.id}>
                  <td style={省略} title={r.发送人}>{r.发送人}</td>
                  <td style={省略}>{时间文(r.时间)}</td>
                  <td style={省略} title={r.摘要}>{r.摘要}</td>
                  <td style={省略}>
                    {r.客户 ? <Link href={`/customers/${r.客户.id}`}>{r.客户.name}<LinkPending /></Link> : "—"}
                    {r.项目 ? <> / <Link href={`/projects/${r.项目.id}`}>{r.项目.name}<LinkPending /></Link></> : null}
                  </td>
                  <td><Tag>{入站状态名[r.状态 as 入站状态] ?? r.状态}</Tag></td>
                  <td>
                    <Button size="small" disabled={忙 || r.状态 === "seen"} onClick={() => 点(r.id, "已看")}>标为已看</Button>{" "}
                    <Button size="small" disabled={忙} onClick={() => 点(r.id, "忽略")}>忽略</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
