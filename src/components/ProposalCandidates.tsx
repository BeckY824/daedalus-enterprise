"use client";

import { useEffect, useState } from "react";
import { 取候选客户们, 取换人现值, type 候选客户们 } from "@/app/(app)/dashboard/candidates";
import type { Proposal } from "@/lib/agent/proposals";
import { 是项目卡 } from "@/lib/agent/project-proposals";

/**
 * T-0392 首页 AI 确认卡：命中的客户有重名 / 很像的几位时，卡上写客户编号并列出其余候选（最多 5 位，服务端按我看得见的范围给），可换人再确认。
 * 没重名什么都不画、不多一步。候选总是按最初出卡的那位取；换人后记着最初那位（换自），applyProposal 再核「这位还在候选里、我看得见」，
 * 写入以点的那位为准。现值（卡出来时那位的旧值）换人后作废，由服务端取新这位此刻的现值重新带上（取换人现值），改档案 / 改状态照旧核被同事改过。
 */
const 能换的种类 = ["set_status", "add_followup", "add_plan", "update_customer", "add_contract"];
export const 可换人的卡 = (p: Proposal): boolean => 能换的种类.includes(p.kind) && !!p.customerId;

export default function ProposalCandidates({ 原, 现, 忙, 换 }: { 原: string; 现: Proposal; 忙: boolean; 换: (p: Proposal) => void }) {
  const [候选, set候选] = useState<候选客户们 | null>(null);
  const [取中, set取中] = useState(false);
  useEffect(() => {
    let 作废 = false;
    取候选客户们(原).then((r) => { if (!作废) set候选(r); }, () => {});
    return () => { 作废 = true; };
  }, [原]);
  if (!候选) return null;
  const 全 = [{ id: 原, 文: 候选.本人 }, ...候选.候选];
  const 当前 = 全.find((c) => c.id === 现.customerId) ?? 全[0];
  const 其余 = 全.filter((c) => c.id !== 当前.id);
  const 要现值 = 现.kind === "update_customer" || 现.kind === "set_status";
  async function 换成(id: string, 文: string) {
    if (现.kind === "add_lead" || 现.kind === "update_channel" || 是项目卡(现.kind)) return;
    const { 现值: _现值, ...余 } = 现 as Proposal & { 现值?: unknown };
    void _现值;
    const 新 = { ...余, customerId: id, customerName: 文.split(" · ")[0] } as Proposal & { 换自?: string; projectId?: string };
    if (id === 原) delete 新.换自;
    else 新.换自 = 原;
    delete 新.projectId; // 关联项目是按客户取的，换人要重选
    // 改档案 / 改状态：换人后由服务端取这位此刻的现值带上，写入前照旧核「出卡后被同事改过」（换回最初那位也重取，保证是此刻的）
    if (要现值) {
      set取中(true);
      const 值 = await 取换人现值(原, id).catch(() => null);
      set取中(false);
      if (!值) return;
      (新 as Proposal & { 现值?: Record<string, string> }).现值 = 值;
    }
    换(新);
  }
  return (
    <div className="prop-cand" data-testid="prop-cand">
      <div className="prop-cand-now" data-testid="prop-cand-now">客户：{当前.文}</div>
      <div className="prop-cand-hint">还有 {其余.length} 位重名 / 很像的，不是这位可以换：</div>
      {其余.map((c) => (
        <button key={c.id} type="button" className="cli-link prop-cand-pick" data-testid="prop-cand-pick" disabled={忙 || 取中} onClick={() => 换成(c.id, c.文)}>
          {c.文}
        </button>
      ))}
    </div>
  );
}
