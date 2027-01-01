"use client";
/** 项目转让框（U-项目-07）：选接手的人；跨业务线时在同一个框里确认项目归哪条线（T-1752，和客户转让同一套）。转走以后去哪由详情页管 */
import { useState } from "react";
import { Input, Modal, Select } from "antd";
import { useCrossLine } from "@/components/useCrossLine";
import type { 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import { 要移交话, type 转法 } from "@/lib/biz-core/project-handover-text";
import { 没同线可选话 } from "@/lib/biz-core/owner-same-line-core";
import { 成员选项 } from "@/lib/utils";
import { 框里原因 } from "@/components/project/detail-note";

const 选人宽 = { width: "100%", marginBottom: 8 };
const 理由框 = { marginTop: 8 };
const 说明色 = { color: "var(--text-muted)" };

type 项目位 = { id: string; ownerId: string; bizLine?: string | null; 企业版?: boolean; 转后都能看?: boolean; 转后还能看?: string[]; 原是市场成员?: true; /** 本人转自己的要先审核、确认（T-1777）；没有 = 当场生效 */ 转让要?: 转法 };

export default function TransferModal({ p, 开, 转给谁, 候选, 忙, 报错, on选, on关, on转 }: {
  p: 项目位; 开: boolean; 转给谁: string | null; 候选: Parameters<typeof 成员选项>[0]; 忙: boolean; 报错: string | null;
  on选: (人: string) => void; on关: () => void; on转: (人: string, 确认: 线确认[], 理由: string) => void;
}) {
  // 随转那一格借来放本项目 id：只转项目，不带客户
  const 跨 = useCrossLine({ 开, 预看: p.企业版 ? (人, 选) => 跨线预看(人, { 项目: 选.随转 }) : undefined, 接手人: 转给谁 ?? undefined, 客户: [], 随转: [p.id], 忙 });
  const [理由, set理由] = useState("");
  const 转给名 = 转给谁 ? (候选.find((m) => m.id === 转给谁)?.name ?? "TA") : null;
  return (
    <Modal
      open={开}
      title="项目转让"
      okText="确认转让"
      okButtonProps={{ disabled: !转给谁 || !!跨.缺话, loading: 忙 }}
      onCancel={on关}
      onOk={() => 转给谁 && on转(转给谁, 跨.确认, 理由.trim())}
      afterClose={() => set理由("")}
    >
      <Select
        showSearch
        optionFilterProp="label"
        style={选人宽}
        placeholder="选接手的人"
        aria-label="转给谁"
        value={转给谁}
        onChange={(v: string) => on选(v)}
        notFoundContent={p.bizLine === "内贸" || p.bizLine === "外贸" ? 没同线可选话(p.bizLine) : "没有同一条业务线的可选同事"}
        options={成员选项(候选).filter((o) => o.value !== p.ownerId)}
      />
      <div style={说明色}>
        {转给名 ? `确认转给 ${转给名}？${p.转后都能看 || (转给谁 && p.转后还能看?.includes(转给谁)) ? "转了以后你还能看这个项目" : "转了以后你看不到这个项目"}，下一步、卡点、沟通记录${p.原是市场成员 ? "" : "、待办、跟进计划"}都跟着项目交给 ${转给名}；${p.转让要 ? 要移交话(p.转让要) : "转了不能撤销"}。` : "选好接手的人，再点「确认转让」。"}
      </div>
      {p.转让要 && <Input.TextArea aria-label="转让理由" placeholder="转让理由（可不填）" maxLength={200} autoSize={{ minRows: 2 }} value={理由} onChange={(e) => set理由(e.target.value)} style={理由框} />}
      {跨.块}
      {开 && <框里原因 话={报错} />}
    </Modal>
  );
}
