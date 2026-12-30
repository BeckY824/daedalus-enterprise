"use client";

import { useState } from "react";
import { Button, Input, Select, Typography } from "antd";
import { 交接人工指定 } from "./actions";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import HandoverCrossLine, { useCrossAsk, type 交接预看函数, type 跨线单 } from "./HandoverCrossLine";
import { WhyOff } from "@/components/SchemeC";
import { 选接手人话 } from "@/lib/disabled-why";

/** 人工指定（T-0384）：全公司找不到别的能接手的人、且我是系统管理员时服务端才给；候选 = 被暂停但能放行的在职成员 */
export type 人工料 = { 候选: { id: string; name: string; 话: string }[] };

/** 离职交接卡里的「人工指定」一行：只在服务端判定找不到人时才会渲染；原因必填；服务端另有同一道判断，这里只是入口 */
export function ManualAssign({ 人, 候选, 单条等确认, 忙, 做, 跨线预看, 问留 }: {
  跨线预看?: 交接预看函数;
  问留: (给: string) => Promise<{ 话: string } | null>;
  人: string;
  候选: 人工料["候选"];
  单条等确认: number;
  忙: boolean;
  做: (key: string, f: () => ReturnType<typeof 交接人工指定>) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [给, set给] = useState<string | undefined>();
  const [因, set因] = useState("");
  const 先看 = useCrossAsk();
  const [跨, set跨] = useState<跨线单 | null>(null);
  const 名 = (id: string) => 候选.find((u) => u.id === id)?.name ?? "";
  const 发 = (to: string, 确认?: 线确认[]) => 做("manual", async () => {
    const r = await 交接人工指定(人, to, { 全部: true }, 因, ...(确认 ? [确认] : []));
    if (r.ok) { set给(undefined); set因(""); }
    return r;
  });
  /** T-1752：要确认业务线的先弹同一个框，确认带上；不用的和原来一样 */
  const 交 = async () => {
    const to = 给 ?? "";
    const 看 = await 先看(跨线预看, 人, to, { 全部: true });
    if (!看) return;
    if (!看.弹) return 发(to, 看.确认);
    set跨({ 对象: { 全部: true }, to, 看: 看.弹, 发, 选: set给, 人们: [], 整批: (x) => ({ 题: `人工指定「${名(x)}」接手全部`, 后果: [{ 标: "之后", 话: `「${名(x)}」确认后才转过去` }] }) });
  };
  const 下拉 = (value: string | undefined, onChange: (v: string) => void) => (
    <Select className="ofb-manual-pick" showSearch optionFilterProp="label" placeholder="选被暂停的接手人" value={value} onChange={onChange} popupMatchSelectWidth={false}
      options={候选.filter((u) => u.id !== 人).map((u) => ({ value: u.id, label: `${u.name}（${u.话}）` }))} />
  );
  return (
    <div className="ofb-manual" data-testid={`ho-manual-${人}`}>
      <Typography.Text type="secondary" className="ofb-manual-t">全公司现在找不到能接手的人（都被暂停接收）。系统管理员可人工指定一位，必须写明原因，会留记录；TA 仍要确认才生效。回避期内的人不能选</Typography.Text>
      {下拉(给, set给)}
      <Input className="ofb-manual-why" placeholder="原因（必填）" maxLength={200} value={因} onChange={(e) => set因(e.target.value)} />
      <WhyOff why={!给 ? 选接手人话 : !因.trim() ? "先写原因" : 单条等确认 > 0 && `还有 ${单条等确认} 笔在等接手人确认，确认或撤回后才能全部交给`}><Button disabled={!给 || !因.trim() || 单条等确认 > 0} loading={忙} onClick={交}>人工指定并全部交给</Button></WhyOff>
      {跨 && <HandoverCrossLine 单={跨} fromId={人} 预看={跨线预看!} 名={名} 问留={问留} 选人={下拉} 关={() => set跨(null)} />}
    </div>
  );
}
