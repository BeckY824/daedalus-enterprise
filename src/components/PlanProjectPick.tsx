"use client";

/**
 * 首页 AI 跟进计划卡的「写到哪个项目」（T-0563 联动 D）：企业版项目模式下，客户有进行中项目就写到项目的下一步。
 * 1 个：只说一句写到它；多个：下拉选，默认选下一步最近到期的（服务端给）；0 个 / 不是项目模式：什么都不显示（照旧写客户跟进计划）。
 * 选了谁最终由服务端再核（属于该客户、进行中、本人能写），这里只是给人看、给人选。
 */
import { useEffect, useState } from "react";
import { Select } from "antd";
import { Field } from "@/components/ProposalCardParts";
import { 计划可选项目 } from "@/app/(app)/dashboard/plan-target-actions";

export default function PlanProjectPick({ customerId, value, onChange, onBlocked, 改期 }: { /** 卡上改期标记指的项目：选的就是它时不摆这句，由改期那一行说 */ 改期?: string; customerId: string; value?: string; onChange: (id: string | undefined) => void; /** 有进行中项目但都不是我负责的：true（卡上确认按钮要灰） */ onBlocked?: (挡: boolean) => void }) {
  const [项目们, set项目们] = useState<{ id: string; name: string; 原下一步文字?: string; 原下一步没日子?: true }[]>([]);
  const [被挡, set被挡] = useState(false);
  useEffect(() => {
    let 作废 = false;
    if (!customerId) return;
    void (async () => {
      try {
        const r = await 计划可选项目(customerId);
        if (作废) return;
        const 挡 = r.ok && !!r.有进行中但不能写;
        set被挡(挡);
        onBlocked?.(挡);
        if (!r.ok || !r.项目们) { set项目们([]); return; }
        set项目们(r.项目们);
        if (!r.项目们.some((x) => x.id === value)) onChange(r.默认);
      } catch { if (!作废) { set项目们([]); set被挡(false); onBlocked?.(false); } }
    })();
    return () => { 作废 = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换客户时重取；value / onChange 变了不用重取
  }, [customerId]);
  if (被挡) return <Field label="写到项目"><span className="prop-proj-one" data-testid="plan-proj-blocked">这位客户的进行中项目都不是你负责的，无法写下一步；可去客户页记待办</span></Field>;
  if (项目们.length === 0) return null;
  const 选中 = 项目们.find((x) => x.id === value) ?? (项目们.length === 1 ? 项目们[0] : undefined);
  const 替换话 = 选中?.原下一步文字 && 选中.id !== 改期 ? <span className="prop-proj-replace" data-testid="plan-proj-replace">（现在的下一步是「{选中.原下一步文字}」{选中.原下一步没日子 ? "，没定日子：它留在项目下一步，这张记进客户跟进计划" : "：两件都留，日子近的当下一步、远的进客户跟进计划；过了期的直接换掉"}）</span> : null;
  if (项目们.length === 1) return <Field label="写到项目"><span className="prop-proj-one" data-testid="plan-proj-one">{项目们[0].name}的下一步</span>{替换话}</Field>;
  return (
    <Field label="写到项目">
      <Select
        size="small"
        className="prop-proj-pick"
        aria-label="写到项目"
        placeholder="选一个进行中项目"
        value={value && 项目们.some((x) => x.id === value) ? value : undefined}
        options={项目们.map((x) => ({ value: x.id, label: x.name }))}
        onChange={(v: string) => onChange(v)}
      />
      {替换话}
    </Field>
  );
}
