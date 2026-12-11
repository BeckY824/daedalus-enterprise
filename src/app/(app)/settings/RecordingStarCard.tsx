"use client";

/**
 * 设置 → 业务配置 →「录音加精确认人」（6.3 第三块）：谁能确认录音加精（主管 = 录音所属沟通负责人的直属上级、总管理、销售教练、系统管理员，多选），
 * 以及多位确认人的规则（任一位确认就算 / 每个选中的类别都要有人确认）。话术库开关关着时整张卡不出现；系统管理员能改，每次改动留审计。
 */
import { useEffect, useState } from "react";
import { Card, Checkbox, Flex, Radio } from "antd";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 读加精设置, 存加精设置 } from "@/app/(app)/script-library/star-actions";

const 角色们 = ["主管", "总管理", "销售教练", "系统管理员"];

export default function RecordingStarCard() {
  const [现, set现] = useState<{ 角色: string[]; 规则: string } | null>(null);
  const [角色, set角色] = useState<string[] | null>(null);
  const [规则, set规则] = useState<string | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读加精设置().then((x) => { if (在) set现(x); }, () => {});
    return () => { 在 = false; };
  }, []);
  if (!现) return null;
  const 角 = 角色 ?? 现.角色;
  const 规 = 规则 ?? 现.规则;
  const 改了 = 角.join() !== 现.角色.join() || 规 !== 现.规则;
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 存加精设置(角, 规);
      if (!r.ok) return r;
      set现({ 角色: 角色们.filter((x) => 角.includes(x)), 规则: 规 });
      set角色(null);
      set规则(null);
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  return (
    <Card title="录音加精确认人" data-testid="star-settings" data-set-find="录音加精 确认人 话术库 提名">
      <p className="muted">所有人都能提名通话录音；提名后进话术库「待确认」，下面选中的人确认、写成话术才进话术库。</p>
      <Flex vertical gap={12}>
      <div><Checkbox.Group data-set-id="business.star_confirmers" aria-label="确认人" value={角} options={角色们} onChange={(v) => set角色(v as string[])} /></div>
      <div><Radio.Group data-set-id="business.star_rule" aria-label="多位确认人规则" value={规} onChange={(e) => set规则(e.target.value)}
        options={[{ value: "任一", label: "任一位确认就算（默认）" }, { value: "每位", label: "选中的每一类都要有人确认" }]} /></div>
      <div><SaveButton disabled={!改了 || 角.length === 0} data-testid="star-settings-save" 做={存}>保存</SaveButton></div>
      </Flex>
    </Card>
  );
}
