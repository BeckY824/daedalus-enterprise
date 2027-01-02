"use client";
/** 签约后只改合同号和类型（T-1260）：金额、币种原样交回，走原来的「改合同」保存 */
import { useState } from "react";
import { Button, Input, Select } from "antd";
import SaveButton from "@/components/SaveButton";
import { 合同类型们 } from "@/lib/project-core/contracts";

export function ContractNoForm({ 号, kind, 做, 取消 }: { 号: string; kind: string; 做: (contractNo: string | null, kind: string) => Promise<{ ok: boolean; error?: string } | void>; 取消: () => void }) {
  const [值, set值] = useState({ 号, kind });
  return (
    <div className="pc-form" data-testid="contract-no-form">
      <div className="pc-form-row">
        <Select aria-label="合同类型" value={值.kind} options={合同类型们.map((k) => ({ value: k, label: k }))} onChange={(v: string) => set值({ ...值, kind: v })} />
        <Input aria-label="合同号" placeholder="合同号（可不填）" maxLength={60} value={值.号} onChange={(e) => set值({ ...值, 号: e.target.value })} />
      </div>
      <div className="pc-form-row">
        <Button onClick={取消}>取消</Button>
        <SaveButton 做={() => 做(值.号.trim() || null, 值.kind)} 已保存="已保存">保存</SaveButton>
      </div>
    </div>
  );
}
