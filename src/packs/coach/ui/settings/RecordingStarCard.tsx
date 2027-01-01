"use client";

/**
 * 设置 → 业务配置 →「录音加精确认人」（6.3 第三块）：谁能确认录音加精（销售管理 = 录音的沟通负责人在其全部下级内（实线、虚线逐级）、总管理、销售教练、系统管理员，多选；还要带这条录音的负责人），
 * 一位确认就算（无「每位都要点」，Even E-1210）。话术库或录音加精开关关着时整张卡不出现；系统管理员能改，每次改动留审计。
 */
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useEffect, useState } from "react";
import { Card, Checkbox, Flex } from "antd";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 读加精设置, 存加精设置 } from "@/packs/coach/ui/script-library/star-actions";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

const 角色们 = ["销售管理", "总管理", "销售教练", "系统管理员"];

/** 读回来的形状不对（没读到 / 报错对象）按没读到：这张卡不出，不把整栏带崩（开关也在这一栏） */
const 好 = (x: unknown): { 角色: string[] } | null => Array.isArray((x as { 角色?: unknown } | null)?.角色) ? (x as { 角色: string[] }) : null;

export default function RecordingStarCard() {
  const [现, set现] = useState<{ 角色: string[] } | null>(null);
  const [角色, set角色] = useState<string[] | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读加精设置().then((x) => { if (在) set现(好(x)); }, () => {});
    return () => { 在 = false; };
  }, []);
  if (!现) return null;
  const 角 = 角色 ?? 现.角色;
  const 改了 = 角.join() !== 现.角色.join();
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 存加精设置(角);
      if (!r.ok) return r;
      set现({ 角色: 角色们.filter((x) => 角.includes(x)) });
      set角色((x) => (x === 角色 ? null : x));
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  return (
    <Card title="录音加精确认人" data-testid="star-settings" data-set-find="录音加精 确认人 话术库 提名">
      <p className="muted">除只读管理员、财务外，看得到录音的人都能提名通话录音（销售教练也能）；提名后进话术库「待确认」，下面选中的人确认、写成话术才进话术库。</p>
      <Flex vertical gap={12}>
      <div><Checkbox.Group data-set-id="business.star_confirmers" aria-label="确认人" value={角} options={角色们} onChange={(v) => set角色(v as string[])} /></div>
      <DirtyMark k="star-confirmers" n={改了 ? 1 : 0} 动作={{ 名: "录音加精确认人", 存: () => (角.length === 0 ? { ok: false, error: "至少选一个角色" } : 存()), 弃: () => set角色(null) }} />
      <CardSave><div><WhyOff why={!改了 ? 没改话 : 角.length === 0 && "至少选一个角色"}><SaveButton disabled={!改了 || 角.length === 0} data-testid="star-settings-save" 做={存}>保存</SaveButton></WhyOff></div></CardSave>
      </Flex>
    </Card>
  );
}
