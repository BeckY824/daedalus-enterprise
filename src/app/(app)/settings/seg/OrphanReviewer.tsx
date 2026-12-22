"use client";

import { useState } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { 设无主线索复核人 } from "../org-actions";
import { useDirtyMark } from "@/lib/settings-dirty";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";

export default function OrphanReviewerCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存, 人选项, 只看 } = ctx;
  const 页面无主 = value.无主线索复核人 ?? null;
  const [无主草稿, set无主草稿] = useState<{ 基于: string | null; 人: string | null } | null>(null);
  const 无主 = 无主草稿 && 无主草稿.基于 === 页面无主 ? 无主草稿.人 : 页面无主;
  const 无主改了 = 无主 !== 页面无主;
  useDirtyMark("org-orphan-reviewer", 无主改了 ? 1 : 0);
  return (
      <Card title="无主线索复核人" extra={只看} data-testid="org-orphan-reviewer">
        <p className="muted">线索判无效、交市场复核时，先找建这条线索的市场成员和他的直属市场管理，再找客户创建人和他的直属市场管理；都找不到（系统补建的、建的人离职了又没有直属市场管理）就交给这位复核、发通知给他。没设交系统管理员。</p>
        <Select data-set-id="org.orphan_reviewer" allowClear showSearch className="org-pick" aria-label="无主线索复核人" disabled={!能改 || 忙("无主")}
          placeholder="没设（交系统管理员）" optionFilterProp="label"
          value={无主 ?? undefined} onChange={(v?: string) => set无主草稿({ 基于: 页面无主, 人: v ?? null })}
          options={人选项} />
        {能改 && (
          <Space wrap className="org-save-row">
            <WhyOff why={!无主改了 && 没改话}><SaveButton disabled={!无主改了 || 忙("无主")} data-testid="org-orphan-reviewer-save" 做={() => 存("无主", () => 设无主线索复核人(无主))}>保存</SaveButton></WhyOff>
            <WhyOff why={!无主改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!无主改了 || 忙("无主")} onClick={() => set无主草稿(null)}>放弃修改</Button></WhyOff>
          </Space>
        )}
      </Card>
  );
}
