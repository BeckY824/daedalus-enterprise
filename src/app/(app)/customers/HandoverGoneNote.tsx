"use client";

import { useEffect, useState } from "react";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import { 最近移交结局 } from "./handover-gone-actions";

const 通用话 = "现在没有等你确认的移交。这笔可能对方已撤回、你已经处理过，或者到期作废了。";
const 审核通用话 = "现在没有等你审核的移交。这笔可能已经审过、发起人撤回了，或者到期作废了。";
const 结局话: Record<string, string> = {
  已撤回: "最近发给你的那笔已经撤回了。",
  已确认: "最近发给你的那笔你已经接受了。",
  已拒收: "最近发给你的那笔你已经拒绝了。",
  已作废: "最近发给你的那笔已经作废了。",
  已改给别人: "最近发给你的那笔已经改给别人了。",
};

/** 从移交消息点进来、现在没有要确认的：在交接条的位置说清楚（T-1720）。查不到、没查成都用通用话 */
export default function HandoverGoneNote({ 关, 审 }: { 关: () => void; /** 从「等你审核」的消息来 */ 审?: boolean }) {
  const [话, set话] = useState<string | null>(null);
  useEffect(() => {
    if (审) return;
    let 在 = true;
    最近移交结局().then(
      (r) => { if (在) set话(r && 结局话[r] ? `现在没有等你确认的移交。${结局话[r]}` : 通用话); },
      () => { if (在) set话(通用话); },
    );
    return () => { 在 = false; };
  }, [审]);
  const 说 = 审 ? 审核通用话 : 话;
  if (!说) return null;
  return (
    <div className="cu-ho-wrap" data-testid="cu-handover-gone" role="status">
      <SchemeBar kind="info" label="移交" actions={<SchemeAct onClick={关}>知道了</SchemeAct>}>{说}</SchemeBar>
    </div>
  );
}
