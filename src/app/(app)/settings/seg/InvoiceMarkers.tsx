"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { 设可标已开票 } from "../org-actions";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "./org-shared";

export default function InvoiceMarkersCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存, 只看 } = ctx;
  const 页面开票 = JSON.stringify(value.可标已开票 ?? []);
  const [开票草稿, set开票草稿] = useState<{ 基于: string; 人: string[] } | null>(null);
  const 开票人 = 开票草稿 && 开票草稿.基于 === 页面开票 ? 开票草稿.人 : (value.可标已开票 ?? []);
  const 开票改了 = JSON.stringify(开票人) !== 页面开票;
  // 可标已开票的候选（E-373 ②）：只列系统管理员和财务（职位或部门）的人（服务端算好的 可标已开票候选，设可标已开票 照拦）。
  // 已经在名单里、后来不再符合的（调出了财务、改了角色、设了只看某人）照留一项、标明，好让人去掉，不显示成一串编号
  const 开票候选 = new Set(value.可标已开票候选 ?? []);
  const 开票选项: { value: string; name: string; label: ReactNode }[] = value.成员.filter((m) => 开票候选.has(m.id) || 开票人.includes(m.id)).map((m) => ({ value: m.id, name: m.name, label: 开票候选.has(m.id) ? m.name : <span title="已不符合条件（调出了财务、改了角色或设了只看某人），勾不进去">{`${m.name}（不能标，请去掉）`}</span> }));
  const 停用开票 = (value.可标已开票停用 ?? []).filter((u) => 开票人.includes(u.id));
  开票选项.push(...停用开票.map((u) => ({ value: u.id, name: u.name, label: <span title="已停用（离职），不能再标已开票，请去掉；他之前勾的照旧留">{`${u.name}（已停用，请去掉）`}</span> })));
  useDirtyMark("org-invoice-markers", 开票改了 ? 1 : 0);
  return (
      <Card title="可标已开票" extra={只看} data-testid="org-invoice-markers" data-set-find="已开票 开票">
        <p className="muted">系统管理员之外，这些人也能在项目上勾「已开票」，看得到的项目都能勾（勾了的项目不能合并）；取消已开票标记：勾上后 30 天内他们自己能取消，过了 30 天只有系统管理员能取消。只能选系统管理员和财务（职位是财务，或在财务部门）的人。点名字上的 × 再保存就收回，他之前勾的照旧留在项目和历史变更里。</p>
        <Select data-set-id="org.invoice_markers" mode="multiple" allowClear className="org-pick" aria-label="可标已开票" disabled={!能改 || 忙("开票")}
          placeholder="没有（只有系统管理员能勾）" optionFilterProp="name"
          value={开票人} onChange={(v: string[]) => set开票草稿({ 基于: 页面开票, 人: v })}
          options={开票选项} />
        {能改 && (
          <Space wrap className="org-save-row">
            <SaveButton disabled={!开票改了 || 忙("开票")} data-testid="org-invoice-markers-save" 做={() => 存("开票", () => 设可标已开票(开票人))}>保存</SaveButton>
            <Button data-set-id="org.act.orgtab1" disabled={!开票改了 || 忙("开票")} onClick={() => set开票草稿(null)}>放弃修改</Button>
          </Space>
        )}
      </Card>
  );
}
