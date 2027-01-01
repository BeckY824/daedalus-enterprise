"use client";

import { useEffect, useState } from "react";
import ProfileUndoList from "@/components/ProfileUndoList";
import { useViewAs } from "@/components/ViewAsContext";
import type { 撤回补画像Action } from "@/app/(app)/projects/actions";
import type { 补画像撤销态 } from "@/lib/project/profile-receipts";
import { 状态句 } from "./audit-ai-detail";

/**
 * 操作记录里的 AI 补画像（ai_apply · 明细里带「画像」）：确认写入的本人展开就看到每一项的去向和「退回 / 整次撤销」，别人看得到记录、没有撤销按钮。
 * 谁能撤：本人且这次没带自动推进、项目此刻还管得了（系统管理员只看每一项的去向和下一步，不出按钮）；撤销走回执同一个 undoProposal
 */
export default function AuditProfileUndo({ id, 报状态 }: { id: string; 报状态?: (id: string, 句: string) => void }) {
  const 视图中 = useViewAs();
  const [记录, set记录] = useState<补画像撤销态 | null>(null);
  const [撤回, set撤回] = useState<typeof 撤回补画像Action | null>(null);
  useEffect(() => {
    let 作废 = false;
    void Promise.all([import("@/app/(app)/projects/actions"), import("@/actions/project-profile-actions")]).then(([m, n]) => { set撤回(() => m.撤回补画像Action); return n.取补画像撤销态Action(id); }).then((r) => { if (!作废) { set记录(r); if (r) 报状态?.(id, 状态句(r)); } }).catch(() => {});
    return () => { 作废 = true; };
  }, [id, 报状态]);
  if (!记录 || !撤回) return null;
  return <ProfileUndoList 号={记录.号} projectId={记录.项目} 画像项={记录.画像项} 项态={记录.项态} 能撤={记录.本人 && 记录.可撤 && !记录.只读 && !视图中} 撤回={撤回} 指引={记录.指引} 客户={记录.customerId} />;
}
