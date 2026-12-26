"use client";
import { useRouter } from "next/navigation";
import { Button } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { useViewAs } from "@/components/ViewAsContext";
import { 撤回交接 } from "../handover-actions";

/** 销售负责人那一格底下：发起人看得见移交还没生效，能当场撤回（T-1217） */
export default function HandoverWaiting({ id, 给, 位数 }: { id: string; 给: string; 位数: number }) {
  const router = useRouter();
  const 视图中 = useViewAs(); // 看别人时不摆撤回
  return (
    <div className="muted" data-testid="handover-waiting">
      移交给「{给}」，等对方确认
      {!视图中 && <InlineConfirm 问={位数 > 1 ? `撤回这笔交接？这笔一共 ${位数} 位，会一起撤回` : "撤回这笔交接？"} 是="撤回" 做={async () => { const r = await 撤回交接(id); router.refresh(); return r; }}>
        <Button type="link" size="small">撤回</Button>
      </InlineConfirm>}
    </div>
  );
}
