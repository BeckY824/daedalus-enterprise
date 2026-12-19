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

export default function PlanProjectPick({ customerId, value, onChange }: { customerId: string; value?: string; onChange: (id: string | undefined) => void }) {
  const [项目们, set项目们] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let 作废 = false;
    if (!customerId) return;
    void (async () => {
      try {
        const r = await 计划可选项目(customerId);
        if (作废 || !r.ok || !r.项目们) { if (!作废) set项目们([]); return; }
        set项目们(r.项目们);
        if (!r.项目们.some((x) => x.id === value)) onChange(r.默认);
      } catch { if (!作废) set项目们([]); }
    })();
    return () => { 作废 = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换客户时重取；value / onChange 变了不用重取
  }, [customerId]);
  if (项目们.length === 0) return null;
  if (项目们.length === 1) return <Field label="写到项目"><span className="prop-proj-one" data-testid="plan-proj-one">{项目们[0].name}的下一步</span></Field>;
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
    </Field>
  );
}
