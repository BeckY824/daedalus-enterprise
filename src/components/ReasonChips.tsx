"use client";
/**
 * 选原因的那一块（从 ConsequenceDialog 拆出来，长相和规矩不变）：常用项是可点的小块，点「其他」原地出一格、必填。
 * 后果框（作废发票、退回公海……）和发票「改」表单（改金额要原因）共用这一份。
 */
import { useRef } from "react";
import { Input } from "antd";
import { 其他项, 其他补充上限, 合其他 } from "@/lib/enterprise/dict-kinds";
import { hasVisibleText } from "@/lib/form-validation";
import { 真回车 } from "@/lib/enter-key";

export type 原因设定 = {
  选项: readonly string[]; 叫?: string; /** 打开时已选好的那一项（预填，点别的或「其他」可改，E-599 二驳回理由） */ 默认选?: string;
  /** 选项里带日期、天数的长句：放不下就折行，不截断 */ 折行?: boolean;
  /** 末尾那项不叫「其他」时指明（发票作废 / 凭证退回叫「其他原因」，前缀「其他原因：」，最多 50 字）；不写 = 字典的「其他」 */
  其他?: { 项: string; 前缀: string; 上限: number };
};

/** 选好没有：选了一项，选的是「其他」还得写了字 */
export const 原因选齐 = (原因: 原因设定, 选: string | null, 写: string): boolean => !!选 && (选 !== (原因.其他?.项 ?? 其他项) || hasVisibleText(写));
/** 没选齐时提示哪儿没填：一项没选 = 「…要选」；选了「其他」没写字 = 要写明原因；选齐了 = null（T-0755） */
export const 原因缺话 = (原因: 原因设定, 选: string | null, 写: string): string | null =>
  原因选齐(原因, 选, 写) ? null : 选 ? `${(原因.叫 ?? "原因").replace(/的?原因$/, "")}选了「${选}」，要写明原因` : `${原因.叫 ?? "原因"}要选`;
/** 提交给服务端的那一句 */
export const 原因成句 = (原因: 原因设定, 选: string | null, 写: string): string | null | undefined =>
  原因.其他 ? (选 === 原因.其他.项 ? (hasVisibleText(写) ? `${原因.其他.前缀}${写.trim()}` : 选) : 选) : 合其他(选, 写);

export default function ReasonChips({ 原因, 选, 写, on选, on写, disabled, on回车 }: { 原因: 原因设定; 选: string | null; 写: string; on选: (o: string) => void; on写: (s: string) => void; disabled?: boolean; on回车?: () => void }) {
  const 写框 = useRef<HTMLInputElement>(null);
  const 其项 = 原因.其他?.项 ?? 其他项;
  return (
    <div className="csq-why" role="radiogroup" aria-label={原因.叫 ?? "原因"} aria-required>
      <div className="csq-why-h">{原因.叫 ?? "原因"}</div>
      <div className="csq-chips">
        {原因.选项.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={选 === o}
            className={原因.折行 ? "csq-chip csq-chip-wrap" : "csq-chip"}
            disabled={disabled}
            onClick={() => {
              on选(o);
              if (o === 其项) requestAnimationFrame(() => 写框.current?.focus());
            }}
          >
            {o}
          </button>
        ))}
      </div>
      {选 === 其项 && (
        <Input
          ref={(r) => {
            写框.current = r?.input ?? null;
          }}
          className="csq-other"
          maxLength={原因.其他?.上限 ?? 其他补充上限}
          showCount
          disabled={disabled}
          placeholder="具体是什么（必填）"
          aria-label={`${原因.叫 ?? "原因"}：其他的具体内容`}
          value={写}
          onChange={(e) => on写(e.target.value)}
          onPressEnter={(e) => 真回车(e) && on回车?.()}
        />
      )}
    </div>
  );
}
