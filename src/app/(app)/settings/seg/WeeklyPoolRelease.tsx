"use client";

/** 设置 → 职责分工「每周放回名单」（T-1914）：打开时自己取一遍；看不了的人取到 null，整块不出现 */
import { useEffect, useState } from "react";
import { Card, Select } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import SaveButton from "@/components/SaveButton";
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 读名单接收人Action, 设名单接收人Action } from "../weekly-pool-release-actions";
import type { OrgCtx } from "./org-shared";

export default function WeeklyPoolReleaseCard({ ctx }: { ctx: OrgCtx }) {
  const [底, set底] = useState<string[] | null>(null);
  const [人, set人] = useState<string[]>([]);
  const [没读到, set没读到] = useState(false);
  const 视图中 = useViewAs(); // 切换视角看别人时不能改
  const 能改 = ctx.能改 && !视图中;
  useEffect(() => {
    let 在 = true;
    void 读名单接收人Action().then((x) => { if (在 && x) { set底(x); set人(x); } }, () => { if (在) set没读到(true); });
    return () => { 在 = false; };
  }, []);
  if (没读到) return <Card title="每周放回名单"><p role="status">没读到，刷新再试</p></Card>;
  if (!底) return null;
  const 没改 = JSON.stringify(人) === JSON.stringify(底);
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 设名单接收人Action(人);
      if (r.ok) set底(人);
      return r;
    } catch (e) {
      return { ok: false, error: 动作出错话(e, "没改成，请稍后再试") };
    }
  }
  return (
    <Card title="每周放回名单" data-testid="org-weekly-pool-release">
      <p className="muted">每周一早上，把上一周「导入后未沟通放回」超过 20 条的人和条数发给这些人。没选人就不发。</p>
      <Select data-set-id="org.weekly_pool_release" mode="multiple" allowClear className="set-pick-wide" aria-label="每周放回名单推给谁"
        disabled={!能改} placeholder="不发" optionFilterProp="label" value={人} onChange={(v: string[]) => set人(v)} options={ctx.人选项} />
      <DirtyMark k="org-weekly-pool-release" n={没改 ? 0 : 1} 动作={{ 名: "每周放回名单", 存, 弃: () => set人(底) }} />
      <div className="set-pick-foot">
        <CardSave><WhyOff why={没改 && 没改话}><SaveButton disabled={没改 || !能改} 未存={!没改} 做={存}>保存</SaveButton></WhyOff></CardSave>
      </div>
    </Card>
  );
}
