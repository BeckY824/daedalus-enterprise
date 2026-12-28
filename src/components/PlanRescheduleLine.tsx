"use client";

/**
 * 首页计划卡的改期那一行（T-1373）：卡上带改期标记时写清改哪件、从哪天到哪天，能说「不是改期」。
 * 只管给人看和记下人的选择（标记的 另记），认不认由服务端写入时核（lib/agent/plan-to-project）。
 */
import type { Proposal } from "@/lib/agent/proposals";
import type { 改下一步标记 } from "@/lib/agent/plan-to-project";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";

/** 话 = 服务端上次退回的那句；定了 = 退回时已定另记（现在那件是别的事），不给点回改期 */
export type 卡上改期标记 = 改下一步标记 & { 话?: string; 定了?: boolean };

/** 服务端退回（返回里有 改下一步）：卡换上新标记和那句话，不当出错。回 true = 是退回 */
export function 换改期卡面(r: { ok: boolean; error?: string; 改下一步?: 改下一步标记 }, 改: (f: (d: Proposal) => Proposal) => void): boolean {
  const 新 = r.改下一步;
  if (!新) return false;
  改((d) => (d.kind === "add_plan" ? { ...d, 改下一步: { ...新, 话: r.error, 定了: 新.另记 } as 卡上改期标记 } : d));
  return true;
}

/** 改期卡没写成：照表写「没记下」 */
export function 没记下话(卡: Proposal, 话: string): string {
  return 卡.kind === "add_plan" && 卡.改下一步 ? `没记下：${话.replace(/^没写进去[：，]?/, "")}` : 话;
}

/** 从哪天改到哪天；同一天同一钟点（或卡上只给了日期）= 不算改期，回 null */
export function 改期两头(原ISO: string, plannedAt: string): [string, string] | null {
  const 原 = 时刻转北京墙钟(new Date(原ISO));
  const 只日期 = /^\d{4}-\d{2}-\d{2}$/.test(plannedAt);
  const 刻 = new Date(plannedAt);
  const 新 = 只日期 ? plannedAt : Number.isNaN(刻.getTime()) ? null : 时刻转北京墙钟(刻);
  if (!原 || !新) return null;
  if (原.slice(0, 10) === 新.slice(0, 10)) return 只日期 || 原 === 新 ? null : [`${原.slice(5, 10)} ${原.slice(11)}`, 新.slice(11)];
  const 短 = (x: string) => (原.slice(0, 4) === 新.slice(0, 4) ? x.slice(5, 10) : x.slice(0, 10));
  return [短(原), 短(新)];
}

export default function PlanRescheduleLine({ 标, plannedAt, projectId, onChange }: { 标?: 卡上改期标记; plannedAt: string; projectId?: string; onChange: (标: 卡上改期标记) => void }) {
  if (!标 || (projectId && projectId !== 标.项目)) return null;
  const 两头 = 标.时 ? 改期两头(标.时, plannedAt) : null;
  const 件 = 标.事 ? `「${标.事}」` : "原来约的";
  return (
    <div data-testid="plan-resched" className="pr-line">
      {标.话 && <div data-testid="plan-resched-back" role="status">{标.话}</div>}
      {两头 && (
        <div>
          <span data-testid="plan-resched-line">{标.另记 ? `另加一条，${件} ${两头[0]} 这件也留着：日子近的当下一步、远的进客户跟进计划` : `把${件}从 ${两头[0]} 改到 ${两头[1]}`}</span>
          {!标.定了 && <button type="button" className="prop-ghost pr-alt" onClick={() => onChange({ ...标, 另记: !标.另记 })}>{标.另记 ? "还是改期" : "不是改期"}</button>}
        </div>
      )}
    </div>
  );
}
