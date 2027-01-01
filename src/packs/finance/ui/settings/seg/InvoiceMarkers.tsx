"use client";

import { useSaved } from "@/lib/settings-draft";
import { useState, type ReactNode } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 设可标已开票 } from "@/app/(app)/settings/org-actions";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "@/app/(app)/settings/seg/org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";

export default function InvoiceMarkersCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存, 只看 } = ctx;
  // 「财务管理」开着改叫财务名单，关着仍叫「可标已开票」（逐字不变）
  const 财务管理开 = !!value.财务管理开;
  const 名单名 = 财务管理开 ? "财务名单" : "可标已开票";
  const [底, 记存] = useSaved(value.可标已开票 ?? []);
  const 页面开票 = JSON.stringify(底);
  const [开票草稿, set开票草稿] = useState<{ 基于: string; 人: string[] } | null>(null);
  const 开票人 = 开票草稿 && 开票草稿.基于 === 页面开票 ? 开票草稿.人 : 底;
  const 开票改了 = JSON.stringify(开票人) !== 页面开票;
  // 可标已开票的候选（E-373 ②）：只列系统管理员和财务（职位或部门）的人（服务端算好的 可标已开票候选，设可标已开票 照拦）。
  // 已经在名单里、后来不再符合的（调出了财务、改了角色、设了只看某人）照留一项、标明，好让人去掉，不显示成一串编号
  const 开票候选 = new Set(value.可标已开票候选 ?? []);
  const 开票选项: { value: string; name: string; label: ReactNode }[] = value.成员.filter((m) => 开票候选.has(m.id) || 开票人.includes(m.id)).map((m) => ({ value: m.id, name: m.name, label: 开票候选.has(m.id) ? m.name : <span title="已不符合条件（调出了财务、改了角色或设了只看某人），勾不进去">{`${m.name}（不能标，请去掉）`}</span> }));
  const 停用开票 = (value.可标已开票停用 ?? []).filter((u) => 开票人.includes(u.id));
  开票选项.push(...停用开票.map((u) => ({ value: u.id, name: u.name, label: <span title="已停用（离职），不能再标已开票，请去掉；他之前勾的照旧留">{`${u.name}（已停用，请去掉）`}</span> })));
  // 存成了：交出去的就是新底；途中又改了的草稿改挂到新底上，仍算没保存
  const 存草 = async () => {
    const r = await 存("开票", () => 设可标已开票(开票人));
    if (r.ok) {
      记存(开票人);
      set开票草稿((x) => (x && x.人 !== 开票人 ? { ...x, 基于: JSON.stringify(开票人) } : null));
    }
    return r;
  };
  useDirtyMark("org-invoice-markers", 开票改了 ? 1 : 0, {
    名: 名单名, 存: () => 存草(),
    弃: () => set开票草稿(null),
  });
  return (
      <Card title={名单名} extra={只看} data-testid="org-invoice-markers" data-set-find={财务管理开 ? "已开票 开票 财务名单 财务 结算" : "已开票 开票"}>
        {财务管理开 && <p className="muted" data-testid="org-finance-roster-note">这份名单就是「财务名单」：名单里的人（和系统管理员）在订单阶段的项目上能填结算金额、{结算底价名}、已开票金额并确认；确认后各处金额按结算金额算，财务不能直接改，要改请系统管理员撤销确认。其他人只能看。名单里的人只能选系统管理员和客户指定的财务账号。</p>}
        <p className="muted">系统管理员之外，这些人也能在项目上勾「已开票」，看得到的项目都能勾（勾了的项目不能合并）；取消已开票标记：勾上后 30 天内他们自己能取消，过了 30 天只有系统管理员能取消。只能选系统管理员和财务（职位是财务，或在财务部门）的人。点名字上的 × 再保存就收回，他之前勾的照旧留在项目和历史变更里。</p>
        <Select data-set-id="org.invoice_markers" mode="multiple" allowClear className="org-pick" aria-label={名单名} disabled={!能改 || 忙("开票")}
          placeholder="没有（只有系统管理员能勾）" optionFilterProp="name"
          value={开票人} onChange={(v: string[]) => set开票草稿({ 基于: 页面开票, 人: v })}
          options={开票选项} />
        {能改 && (
          <Space wrap className="org-save-row">
            <WhyOff why={!开票改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!开票改了 || 忙("开票")} onClick={() => set开票草稿(null)}>放弃修改</Button></WhyOff>
            <CardSave><WhyOff why={!开票改了 && 没改话}><SaveButton disabled={!开票改了 || 忙("开票")} data-testid="org-invoice-markers-save" 做={存草}>保存</SaveButton></WhyOff></CardSave>
          </Space>
        )}
      </Card>
  );
}
