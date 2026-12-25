"use client";

/**
 * 建档向导查重撞了（有负责人在跟）的出口：填来源和这次的情况，写进现有项目并收到组员邀请，不用再建一份。
 * 写哪、发不发邀请都是服务端定的（customers/same-number-actions.ts）；这里只收两格、显示反馈。
 * 那段话按 情况 说（11-03 B6-8 / B7-4）：没项目写进客户沟通、不提邀请；自己负责、已在组也不提邀请；待分配（X-87）说通知能分配的人。
 */
import { useState } from "react";
import { Alert, Button, Input, Space } from "antd";
import ChannelPicker, { type 可选渠道 } from "@/components/ChannelPicker";
import { 同号协同录入 } from "@/app/(app)/customers/same-number-actions";
import type { 协同情况 } from "@/lib/enterprise/same-number-collab";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useFormDraft } from "@/components/FormDraft";

function 说法(情况: 协同情况 | undefined): { 话: string; 按钮: string } {
  // 待分配的线索（X-87）：还没有负责人，不提负责人、不提邀请
  if (情况?.待分配) return { 话: "这个号码在一条待分配的线索里（还没有负责人）。把这次的来源和情况写进客户沟通记录，会通知能分配的人：", 按钮: "写进客户沟通" };
  if (情况?.自己负责) return 情况.有项目 ? { 话: "这个号码已在你自己的项目里。把这次的来源和情况写进去：", 按钮: "写进现有项目" } : { 话: "这个号码已在你自己的客户里。把这次的来源和情况写进客户沟通记录：", 按钮: "写进客户沟通" };
  if (情况 && !情况.有项目) return { 话: "这个号码有人在跟（还没有项目）。把这次的来源和情况写进客户沟通记录，负责人不变，会通知负责人：", 按钮: "写进客户沟通" };
  if (情况?.已在组) return { 话: "这个号码有人在跟，你已在项目组。把这次的来源和情况写进现有项目，负责人不变：", 按钮: "写进现有项目" };
  return { 话: "这个号码有人在跟。把这次的来源和情况写进现有项目，负责人不变，你会收到组员邀请：", 按钮: "写进现有项目" };
}

export default function SameNumberEntry({ 类型, 值, 渠道们, 默认渠道, 情况 }: { 类型: string | undefined; 值: string; 渠道们: 可选渠道[]; 默认渠道: string | null; 情况?: 协同情况 }) {
  const [渠道, set渠道] = useState<string | null>(默认渠道);
  const [内容, set内容] = useState("");
  const [忙, set忙] = useState(false);
  const [反馈, set反馈] = useState("");
  // 没写进去的原因写在按钮下面（role=alert），不弹顶部提示；写进去了整块换成成功那句（反馈）
  const [错, set错] = useState("");
  // 「这次的情况」打了没交的字留草稿（复盘第 1 类：刷新、发版后再查到同一个号带回）；写进去了就删
  const 稿 = useFormDraft({ 键: 值 ? `同号再录:${类型 ?? ""}:${值}` : null, 值: { 内容 }, 带回: (v) => { if (v.内容 !== undefined) set内容(v.内容); } });

  async function 交() {
    set忙(true);
    set错("");
    try {
      const r = await 同号协同录入(类型 ?? "", 值, { 渠道id: 渠道, 内容 });
      if (r.ok) {
        稿.存好了();
        set反馈(r.反馈);
      }
      else set错(r.error);
    } catch (出错) {
      set错(动作出错话(出错, "没写进去，请稍后再试"));
    } finally {
      set忙(false);
    }
  }

  const 说 = 说法(情况);
  if (反馈) return <Alert style={{ marginTop: 8 }} type="success" showIcon title={反馈} />;
  return (
    <Space direction="vertical" size={6} style={{ marginTop: 8, width: "100%" }}>
      <div>{说.话}</div>
      <ChannelPicker aria-label="这次的来源" 层级="两级" channels={渠道们} value={渠道} allowClear={false} placeholder="这次的来源（渠道）" onChange={(v) => set渠道(v ?? null)} />
      {稿.提示}
      <Input.TextArea aria-label="这次的情况" rows={2} maxLength={2000} value={内容} onChange={(e) => set内容(e.target.value)} placeholder="这次沟通了什么（选填）" />
      <Button size="small" type="primary" loading={忙} onClick={交}>{说.按钮}</Button>
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </Space>
  );
}

/** 对方系统原样的查重提示带着开头的符号（✅⛔📒 这类）；界面上不摆符号（规则 E），字照旧 */
export function 去符号(s: string): string {
  return s.replace(/^[\p{Extended_Pictographic}\uFE0F]+/u, "");
}
