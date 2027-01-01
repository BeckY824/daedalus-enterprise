"use client";

/**
 * 设置 → 业务配置 →「销售管理工作台」（企业版，二阶段 6.3，E-1201 第二条）：
 * 整个功能的开关（默认关）+ 五条「本周要不要教练」触发规则，每条单独开关、天数可改。系统管理员改，别人只读；改完留痕。
 * 前三条默认开（7 天没沟通 / 下一步过期 1 天 / 同节点停 14 天），后两条默认关、能自己打开。打开时自己取一遍，页签不用多传。
 */
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useEffect, useState, type ReactNode } from "react";
import { Card, InputNumber, Switch } from "antd";
import { InfoTip, WhyOff } from "@/components/SchemeC";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 教练台设置概况 } from "@/packs/coach/lib/coach-desk-config";
import { 触发键们, 触发名, 触发说明, 天数最大, 天数最小, type 触发配置, type 触发键 } from "@/packs/coach/lib/coach-desk-rules";
import { 读教练台设置, 设教练台开关, 设教练台触发 } from "@/packs/coach/ui/settings/coach-desk-actions";
import { 没改话 } from "@/lib/disabled-why";
import { useFlip } from "@/components/settings/use-flip";

const 好 = (x: unknown): 教练台设置概况 | null => {
  const o = x as 教练台设置概况 | null;
  return o && typeof o === "object" && o.配置 && typeof o.开 === "boolean" ? o : null;
};

function RuleRow({ 键, 开关, 天数, 当前 }: { 键: 触发键; 开关: ReactNode; 天数: ReactNode; 当前: number }) {
  return (
    <li className="cdc-row" data-testid={`coach-desk-rule-${键}`}>
      <span className="cdc-name">{开关}<span className="cdc-ell">{触发名[键]}</span><InfoTip text={触发说明[键].replace("N", String(当前))} label={`${触发名[键]}说明`} /></span>
      <span className="cdc-days">{天数}<span className="muted">天</span></span>
    </li>
  );
}

export default function CoachDeskCard() {
  const [概况, set概况] = useState<教练台设置概况 | null>(null);
  const [草稿, set草稿] = useState<触发配置 | null>(null);
  const [错, set错] = useState<string | null>(null);

  const [显, 先变] = useFlip();

  useEffect(() => {
    let 还在 = true;
    void 读教练台设置().then((x) => 还在 && set概况(好(x)), () => {});
    return () => {
      还在 = false;
    };
  }, []);

  if (!概况) return null;
  const 值 = 草稿 ?? 概况.配置;
  const 改了 = 草稿 != null && 触发键们.some((k) => 草稿[k].开 !== 概况.配置[k].开 || 草稿[k].天数 !== 概况.配置[k].天数);
  const 合格 = 触发键们.every((k) => Number.isInteger(值[k].天数) && 值[k].天数 >= 天数最小[k] && 值[k].天数 <= 天数最大);
  const 改 = (k: 触发键, p: Partial<{ 开: boolean; 天数: number | null }>) =>
    set草稿({ ...值, [k]: { ...值[k], ...(p.开 !== undefined ? { 开: p.开 } : {}), ...(p.天数 !== undefined ? { 天数: p.天数 ?? NaN } : {}) } });

  async function 切开关(开: boolean) {
    set错(null);
    try {
      const r = await 先变(!开, 开, () => 设教练台开关(开));
      if (!r.ok) return set错(r.error);
      set概况(好(r.概况));
    } catch (出错) {
      set错(动作出错话(出错, "没改成，请稍后再试"));
    }
  }
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 设教练台触发(值);
      if (!r.ok) return r;
      set概况(好(r.概况));
      set草稿((x) => (x === 草稿 ? null : x));
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  const 禁 = !概况.能改;
  const 钮 = (k: 触发键, id: ReactNode, 天: ReactNode) => <RuleRow key={k} 键={k} 开关={id} 天数={天} 当前={值[k].天数} />;

  return (
    <Card
      title="销售管理工作台"
      data-testid="coach-desk-card"
      data-set-find="销售管理工作台 教练台 本周要教练 触发条件"
      extra={禁 && <span className="muted">{概况.只读原因 === "视图" ? "切换视图中不能改" : "只有系统管理员能改"}</span>}
    >
      <p className="muted cdc-note">
        打开后，销售管理、总管理、销售教练等能在左栏看到「教练台」：我带的人里谁本周要教练、为什么。关着时没有入口，地址直开只说这个功能还没打开。下面每一条单独开关、天数可改。
      </p>
      <div className="cdc-master">
        <Switch data-set-id="business.coach_desk" aria-label="销售管理工作台开关" checked={显(概况.开)} disabled={禁} onChange={(v) => void 切开关(v)} />
        <span>{显(概况.开) ? "已打开" : "已关闭（默认）"}</span>
      </div>
      <ul className="cdc-list" data-testid="coach-desk-rules">
        {钮("noContact",
          <Switch data-set-id="business.coach_desk_no_contact_on" aria-label="没沟通触发" size="small" checked={值.noContact.开} disabled={禁} onChange={(v) => 改("noContact", { 开: v })} />,
          <InputNumber data-set-id="business.coach_desk_no_contact_days" aria-label="没沟通天数" min={天数最小.noContact} max={天数最大} precision={0} value={Number.isNaN(值.noContact.天数) ? null : 值.noContact.天数} disabled={禁} onChange={(v) => 改("noContact", { 天数: v })} />)}
        {钮("nextOverdue",
          <Switch data-set-id="business.coach_desk_next_overdue_on" aria-label="下一步过期触发" size="small" checked={值.nextOverdue.开} disabled={禁} onChange={(v) => 改("nextOverdue", { 开: v })} />,
          <InputNumber data-set-id="business.coach_desk_next_overdue_days" aria-label="下一步过期天数" min={天数最小.nextOverdue} max={天数最大} precision={0} value={Number.isNaN(值.nextOverdue.天数) ? null : 值.nextOverdue.天数} disabled={禁} onChange={(v) => 改("nextOverdue", { 天数: v })} />)}
        {钮("nodeStuck",
          <Switch data-set-id="business.coach_desk_node_stuck_on" aria-label="同节点停滞触发" size="small" checked={值.nodeStuck.开} disabled={禁} onChange={(v) => 改("nodeStuck", { 开: v })} />,
          <InputNumber data-set-id="business.coach_desk_node_stuck_days" aria-label="同节点停滞天数" min={天数最小.nodeStuck} max={天数最大} precision={0} value={Number.isNaN(值.nodeStuck.天数) ? null : 值.nodeStuck.天数} disabled={禁} onChange={(v) => 改("nodeStuck", { 天数: v })} />)}
        {钮("topicNoReply",
          <Switch data-set-id="business.coach_desk_topic_no_reply_on" aria-label="教练主题没回触发" size="small" checked={值.topicNoReply.开} disabled={禁} onChange={(v) => 改("topicNoReply", { 开: v })} />,
          <InputNumber data-set-id="business.coach_desk_topic_no_reply_days" aria-label="教练主题没回天数" min={天数最小.topicNoReply} max={天数最大} precision={0} value={Number.isNaN(值.topicNoReply.天数) ? null : 值.topicNoReply.天数} disabled={禁} onChange={(v) => 改("topicNoReply", { 天数: v })} />)}
        {钮("blockerOver",
          <Switch data-set-id="business.coach_desk_blocker_over_on" aria-label="卡点超时限触发" size="small" checked={值.blockerOver.开} disabled={禁} onChange={(v) => 改("blockerOver", { 开: v })} />,
          <InputNumber data-set-id="business.coach_desk_blocker_over_days" aria-label="卡点超时限天数" min={天数最小.blockerOver} max={天数最大} precision={0} value={Number.isNaN(值.blockerOver.天数) ? null : 值.blockerOver.天数} disabled={禁} onChange={(v) => 改("blockerOver", { 天数: v })} />)}
      </ul>
      <p className="muted cdc-note">「卡点超时限」的天数是超过解决时限后再宽限几天，填 0 = 一过时限就算。「天」按取数时刻往回数满 24 小时，不按日历日。</p>
      {错 && <div className="cdc-err" role="alert">{错}</div>}
      {概况.能改 && (
        <div className="cdc-save">
          <DirtyMark k="coach-desk" n={改了 ? 1 : 0} 动作={{ 名: "销售管理工作台", 存: () => (合格 ? 存() : { ok: false, error: "有天数没填对，改对才能保存" }), 弃: () => set草稿(null) }} />
          <CardSave><WhyOff why={!改了 ? 没改话 : !合格 && "有天数没填对，改对才能保存"}><SaveButton disabled={!改了 || !合格} data-testid="coach-desk-save" 做={存}>保存</SaveButton></WhyOff></CardSave>
        </div>
      )}
    </Card>
  );
}
