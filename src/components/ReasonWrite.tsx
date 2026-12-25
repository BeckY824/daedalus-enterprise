"use client";
/** 手填原因的那一格（T-1041）：和点选块 ReasonChips 并存，由 ConsequenceDialog 的 填写 用。差几个字边写边说，判法和服务端同一份（reason-text.ts） */
import { useId, useImperativeHandle, type RefObject } from "react";
import { Input } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { 原因上限, 手填原因缺话, 规整手填原因, type 原因来源, type 原因门槛 } from "@/lib/enterprise/reason-text";

/** 门槛由服务端读好传进来（读原因门槛） */
export type 填写设定 = { 叫?: string; 门槛: 原因门槛; 来源: 原因来源; 提示?: string; /** 留草稿用：动作 + 那条东西的编号（`判无效:<项目id>`），刷新、关了再开字还在；null = 不留 */ 草稿键: string | null; /** 原来可不写的（转让）：空着不提示、不挡；写了照样要够字 */ 可不写?: boolean };

export const 填写缺话 = (写: string, 填写: 填写设定): string | null => 填写.可不写 && !规整手填原因(写) ? null : 手填原因缺话(写, 填写.门槛, 填写.来源);

export default function ReasonWrite({ 填写, 写, on写, disabled, 收草稿 }: { 填写: 填写设定; 写: string; on写: (s: string) => void; disabled?: boolean; /** 交成了由外层调一下，把草稿删掉 */ 收草稿?: RefObject<(() => void) | null> }) {
  const 提示id = useId();
  const 叫 = 填写.叫 ?? "原因";
  const 草稿 = useFormDraft({ 键: 填写.草稿键 ?? null, 值: { 写 }, 带回: (v) => on写(v.写 ?? "") });
  useImperativeHandle(收草稿, () => () => 草稿.存好了());
  const 缺 = 填写缺话(写, 填写);
  return (
    <div className="csq-why">
      <div className="csq-why-h">{叫}</div>
      {草稿.提示}
      <Input.TextArea
        aria-label={叫}
        aria-required={!填写.可不写}
        aria-describedby={提示id}
        autoSize={{ minRows: 2, maxRows: 5 }}
        maxLength={原因上限}
        disabled={disabled}
        placeholder={填写.提示}
        value={写}
        onChange={(e) => on写(e.target.value)}
      />
      <div id={提示id} aria-live="polite" className="csq-why-tip">{缺}</div>
    </div>
  );
}
