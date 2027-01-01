"use client";

import { useSaved } from "@/lib/settings-draft";
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useState } from "react";
import { Select } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { 免打扰时段问题, 晚结束话, 结束最早, 结束最晚, 钟点话, type 免打扰时段 } from "@/lib/biz-core/quiet-hours";
import { 设免打扰时段 } from "../quiet-actions";
import type { OrgCtx } from "./org-shared";

const 半点们 = Array.from({ length: 48 }, (_, i) => ({ value: i / 2, label: 钟点话(i / 2) }));
const 结束们 = 半点们.filter((o) => o.value >= 结束最早 && o.value <= 结束最晚);

/** 设置 → 组织规则 →「免打扰」下面的起止时刻（T-0469）：全公司一套；早上的汇总提醒跟着结束时刻发 */
export default function QuietHoursRow({ ctx, 值: 页值 }: { ctx: OrgCtx; 值: 免打扰时段 }) {
  const { 能改, 忙, 存 } = ctx;
  const [值, 记存] = useSaved(页值);
  // 「基于」是动手时页面上的值：页面数据一变（存成了 / 别人也改了）就听页面的
  const [草稿, set草稿] = useState<{ 基于: 免打扰时段; 改: 免打扰时段 } | null>(null);
  const 在改 = 草稿 && 草稿.基于.起 === 值.起 && 草稿.基于.止 === 值.止 ? 草稿.改 : 值;
  const 改了 = 在改.起 !== 值.起 || 在改.止 !== 值.止;
  const 存草 = async () => {
    const 真存: { 值?: 免打扰时段 } = {};
    const r = await 存("免打扰时段", async () => { const x = await 设免打扰时段(在改, 值); if (x.ok) 真存.值 = x.值; return x; });
    if (r.ok) {
      // 别人刚改过另一头时，真存下的和交上去的不一样，听服务端的（T-1662）
      const 存下 = 真存.值 ?? 在改;
      记存(存下);
      set草稿((x) => (x && x.改 !== 在改 ? { ...x, 基于: 存下 } : null));
    }
    return r;
  };
  const 问题 = 改了 ? 免打扰时段问题(在改) : null;
  const 晚话 = 问题 ? null : 晚结束话(在改.止);
  const 选 = (x: Partial<免打扰时段>) => set草稿({ 基于: 值, 改: { ...在改, ...x } });
  const 锁 = !能改 || 忙("免打扰时段");
  return (
    <div className="org-rule org-rule-sub quiet-hours" data-testid="org-quiet-hours">
      <span className="org-rule-name">时段</span>
      <div className="quiet-hours-row">
        <Select data-set-id="org.rule.quiet_hours_start" size="small" value={在改.起} options={半点们} disabled={锁} aria-label="免打扰开始" onChange={(起: number) => 选({ 起 })} />
        <span className="muted">到</span>
        <Select data-set-id="org.rule.quiet_hours_end" size="small" value={在改.止} options={结束们} disabled={锁} aria-label="免打扰结束" onChange={(止: number) => 选({ 止 })} />
        {能改 && <DirtyMark k="quiet-hours" n={改了 ? 1 : 0} 动作={{ 名: "免打扰时段", 存: () => (问题 ? { ok: false, error: 问题 } : 存草()), 弃: () => set草稿(null) }} />}
        {能改 && <CardSave><WhyOff why={!改了 ? 没改话 : 问题}><SaveButton disabled={锁 || !改了 || !!问题} 做={存草}>保存</SaveButton></WhyOff></CardSave>}
      </div>
      {问题 && <p className="org-rule-say org-rule-lock" role="alert">{问题}</p>}
      {晚话 && <p className="org-rule-say" role="status" data-testid="quiet-late">{晚话}</p>}
      <p className="muted org-rule-say">北京时间，全公司一套，开始比结束晚就是跨到第二天早上。早上的汇总提醒（每日汇总、扫库、转让异议、待认领）在结束时刻发，免打扰关着也按这里的结束时刻。改了立即生效：新来的线索按新时段计时；已经在计时的线索，不会比提醒里写明的时刻更早收回。</p>
    </div>
  );
}
