"use client";
/** 设置 → 企业版导入批次表里要先看后果的两颗钮：整批撤回、恢复。后果框由批次页挂 */
import { Button } from "antd";
import type { useConsequence } from "@/components/ConsequenceDialog";
import { WhyOff } from "@/components/SchemeC";
import type { 做的结果 } from "@/lib/confirm-result";

type Props = { 写挡: Parameters<typeof WhyOff>[0]["why"]; 忙: boolean; 问后果: ReturnType<typeof useConsequence>[0]; 做: () => 做的结果 | Promise<做的结果> };

export function 撤回钮({ 写挡, 忙, 问后果, 做, 培育 }: Props & { /** 为这批新建的潜客培育项目个数 */ 培育?: number }) {
  return (
    <WhyOff why={写挡}>
      <Button data-set-id="enterprise.batches" size="small" danger disabled={忙} onClick={() => void 问后果({
        题: "整批撤回？",
        后果: [
          { 标: "会撤掉", 级: "危", 话: "这批新建的删掉（进回收站），更新过的还原成导入前" },
          ...(培育 ? [{ 标: "培育", 级: "警" as const, 话: `为这批新建的 ${培育} 个「潜客培育」项目会一起撤掉；项目里后来又记了别的内容的不撤，撤完会列出来` }] : []),
          { 标: "不动", 话: "导入之后又被人改过的不动，撤完会列出来" },
          { 标: "之后", 话: "之后还能恢复" },
        ],
        是: "撤回", 做,
      })}>撤回</Button>
    </WhyOff>
  );
}

export function 恢复钮({ 写挡, 忙, 问后果, 做 }: Props) {
  return (
    <WhyOff why={写挡}>
      <Button data-set-id="enterprise.batches" size="small" disabled={忙} onClick={() => void 问后果({
        题: "把撤回的恢复回来？",
        后果: [{ 标: "会改回", 级: "警", 话: "这批撤回过的记录恢复回来" }],
        是: "恢复", 危: false, 做,
      })}>恢复</Button>
    </WhyOff>
  );
}
