"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { useViewAs } from "@/components/ViewAsContext";
import { 跑出原因 } from "@/lib/confirm-result";
import { 等审核话 } from "@/lib/biz-core/project-handover-text";
import { 撤回交接 } from "@/actions/handover-actions";

/** 销售负责人那一格底下：发起人看得见移交还没生效，能当场撤回（T-1217） */
export default function HandoverWaiting({ id, 给, 位数, 审核中, 审核人, 量词 = "位", 能撤 = true }: { id: string; 给: string; 位数: number; 审核中?: boolean; 审核人?: string[]; 量词?: "位" | "个"; 能撤?: boolean }) {
  const router = useRouter();
  const 视图中 = useViewAs(); // 看别人时不摆撤回
  const [错, set错] = useState<string | null>(null); // 确认条自己不写原因（T-1588）
  return (
    <div className="muted" data-testid="handover-waiting">
      移交给「{给}」，{审核中 ? 等审核话(审核人) : 能撤 ? "等对方确认" : "等接手人确认"}
      {!视图中 && 能撤 && <InlineConfirm 问={位数 > 1 ? `撤回这笔交接？这笔一共 ${位数} ${量词}，会一起撤回` : "撤回这笔交接？"} 是="撤回" 做={async () => { set错(null); const 因 = await 跑出原因(() => 撤回交接(id)); set错(因); if (因) return { ok: false, error: 因 }; router.refresh(); }}>
        <Button type="link" size="small">撤回</Button>
      </InlineConfirm>}
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </div>
  );
}
