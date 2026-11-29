"use client";

import { useEffect, useState } from "react";
import ProfileUndoList from "@/components/ProfileUndoList";
import type { 撤回补画像Action } from "@/app/(app)/projects/actions";
import type { 补画像记录 } from "@/lib/project/profile-receipts";

/**
 * 操作记录里的 AI 补画像（ai_apply · 明细里带「画像」）：确认写入的本人展开就看到每一项的去向和「退回 / 整次撤销」，别人看得到记录、没有撤销按钮。
 * 谁能撤由服务端判（取补画像撤销态Action 只给本人），撤销走回执同一个 undoProposal
 */
export default function AuditProfileUndo({ id }: { id: string }) {
  const [记录, set记录] = useState<补画像记录 | null>(null);
  const [撤回, set撤回] = useState<typeof 撤回补画像Action | null>(null);
  useEffect(() => {
    let 作废 = false;
    void import("@/app/(app)/projects/actions").then((m) => { set撤回(() => m.撤回补画像Action); return m.取补画像撤销态Action(id); }).then((r) => { if (!作废) set记录(r); }).catch(() => {});
    return () => { 作废 = true; };
  }, [id]);
  if (!记录 || !记录.可撤 || !撤回) return null;
  return <ProfileUndoList 号={记录.号} projectId={记录.项目} 画像项={记录.画像项} 项态={记录.项态} 能撤={!记录.只读} 撤回={撤回} />;
}
