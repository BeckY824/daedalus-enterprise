"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, message } from "antd";
import { 冷项目三选一 } from "../../projects/actions";
import type { 三选一卡 } from "@/lib/enterprise/cold-project-choice";

/** 冷项目 180 天三选一卡（E-908）：负责人本人三颗按钮；上级 / 别人只读看见，不能代选（换人走项目转让） */
export default function ColdChoiceCard({ projectId, 卡 }: { projectId: string; 卡: 三选一卡 }) {
  const router = useRouter();
  const [忙, 开始] = useTransition();
  const [原因, 设原因] = useState("");
  const [要原因, 设要原因] = useState<"结束项目" | "放回公海" | null>(null);
  const 选 = (选: "结束项目" | "放回公海" | "继续跟") => 开始(async () => {
    const r = (await 冷项目三选一(projectId, 选, { 备注: 原因, 原因, 无效原因: 原因 })) as { ok: boolean; error?: string; 待审批?: boolean };
    if (r.ok) { message.success(选 === "继续跟" ? "已顺延 30 天" : "已处理"); 设要原因(null); router.refresh(); }
    else if (r.待审批) { message.info("已选放回，等上级审批"); router.refresh(); }
    else message.error(r.error ?? "没有成功");
  });
  const 说 = `这个项目已经 ${卡.天} 天没动静。请选：结束项目、放回线索公海，或继续跟（顺延 30 天，最多 3 次，已顺延 ${卡.已顺延} 次）。不选，第 ${卡.推总管理天} 天交条线总管理裁决。`;
  return (
    <div className="cd-cold-choice" style={{ border: "1px solid #ffd591", background: "#fff7e6", padding: "8px 12px", borderRadius: 6, margin: "8px 0" }}>
      <div style={{ fontWeight: 600 }}>冷项目需要你选一下</div>
      <div style={{ margin: "4px 0" }}>{说}</div>
      {卡.走成交365 && <div style={{ color: "#ad6800" }}>这是名下最后一个项目；结束后若满足成交条件，客户改按成交客户 365 天计时。</div>}
      {卡.等审批 ? <div>已选放回，等上级审批。</div> : !卡.能选 ? <div style={{ color: "#8c8c8c" }}>只有项目负责人能选；换人跟请用项目转让。</div> : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            <Button size="small" loading={忙} onClick={() => 设要原因("结束项目")}>结束项目</Button>
            <Button size="small" loading={忙} onClick={() => 设要原因("放回公海")}>放回公海</Button>
            <Button size="small" type="primary" loading={忙} disabled={!卡.能继续跟} onClick={() => 选("继续跟")}>继续跟</Button>
          </div>
          {要原因 && (
            <div style={{ marginTop: 6, display: "flex", gap: 8 }}>
              <Input size="small" placeholder={`${要原因}的原因`} value={原因} onChange={(e) => 设原因(e.target.value)} />
              <Button size="small" danger loading={忙} onClick={() => 选(要原因)}>确认{要原因}</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
