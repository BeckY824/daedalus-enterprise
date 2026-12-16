"use client";

/** 项目附件每一行的「改类型」（T-0498）：只在 合同 / 方案 / 验收 / 其它 之间改；谁能改由服务端按「能删这份附件」判，这里只管摆、说原因。 */
import { useState } from "react";
import { Select } from "antd";
import { 基础类型们, 分类转类型, type 基础类型 } from "@/lib/project/attach-kind-rules";
import { 改附件类型Action } from "./attach-kind-actions";

export function AttachKindChange({ id, 当前, projectId, 完成 }: { id: string; 当前: string; projectId: string; 完成: (推到?: string[]) => void }) {
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 现 = 分类转类型(当前);
  return (
    <span className="akind-chg" data-testid="attach-kind-change">
      <Select<基础类型> size="small" className="akind-chg-sel" aria-label="改类型" value={现} disabled={忙} options={基础类型们.map((t) => ({ value: t, label: t }))}
        onChange={async (v) => {
          if (v === 现) return;
          set忙(true); set错("");
          try {
            const r = await 改附件类型Action(id, v, projectId);
            if (!r.ok) set错(r.error); else 完成(r.自动推到);
          } catch { set错("没改成，请检查网络后再试"); } finally { set忙(false); }
        }} />
      {错 && <span role="alert" className="akind-err" data-testid="attach-kind-change-err">{错}</span>}
    </span>
  );
}
