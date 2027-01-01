"use client";

import { useEffect, useState, useTransition } from "react";
import AudioPlayer from "@/components/AudioPlayer";
import { App, Button, Input, Modal, Select, Tooltip } from "antd";
import EmptyBlock from "@/components/EmptyBlock";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import type { 场景行 } from "@/packs/coach/lib/script-lib";
import type { 待确认行 } from "@/packs/coach/lib/recording-star";
import { 读待确认录音, 撤销录音提名, 驳回录音提名, 确认录音提名 } from "@/packs/coach/ui/script-library/star-actions";
import { useConsequence } from "@/components/ConsequenceDialog";
import ApproveNote from "@/components/ApproveNote";
import { 理由上限, 缺驳回理由话 } from "@/lib/enterprise/reject-reason";
import InlineConfirm from "@/components/InlineConfirm";

const 时间文 = (iso: string) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date(iso));
type 编 = { id: string; title: string; body: string; sceneId: string | null; bizLine: string | null; 附言: string };

/**
 * 话术库「待确认」页签（录音加精）：列我提名的和我能确认的录音提名。
 * 确认 = 听录音、写要点摘要成一条话术（挂场景、业务线默认取客户的，可改成内贸 / 外贸 / 通用）；
 * 一位确认就写摘要入库（无「每位都要点」）。驳回 / 撤销各一步确认
 */
export default function StarPending({ 场景们, 视图中 }: { 场景们: 场景行[]; 视图中: boolean }) {
  const { message } = App.useApp();
  const [行们, 设行们] = useState<待确认行[] | null>(null);
  const [读错, 设读错] = useState(false);
  const [忙, 开始] = useTransition();
  const [编, 设编] = useState<编 | null>(null);
  const 刷 = () => void 读待确认录音().then((r) => { 设行们(r); 设读错(false); }, () => 设读错(true));
  useEffect(() => { 刷(); }, []);
  const 做 = (f: () => Promise<{ ok: boolean; error?: string }>, 成功话: string, 完?: () => void) =>
    开始(async () => {
      const r = await f();
      if (!r.ok) return void message.error(r.error ?? "没成功，请稍后再试");
      message.success(成功话);
      完?.();
      刷();
    });
  const [问后果, 后果框] = useConsequence();
  const 开确认 = (r: 待确认行) => {
    设编({ id: r.id, title: "", body: "", sceneId: null, bizLine: r.默认业务线, 附言: "" });
  };
  const 驳回 = (r: 待确认行) => {
    void 问后果({
      题: "驳回这条提名？",
      后果: [{ 标: "之后", 级: "警", 话: "这条录音以后不能再提名" }, ...(r.本人提名 ? [] : [{ 标: "通知", 话: "提名人会收到通知；还看得到这位客户的，也会收到理由" }])],
      一句: { 占位: "驳回理由（必填，不要写电话）", 缺话: 缺驳回理由话, 上限: 理由上限 },
      是: "驳回",
      做: (理由) => 交(() => 驳回录音提名(r.id, 理由 ?? ""), "已驳回"),
    });
  };
  const 交 = async (f: () => Promise<{ ok: boolean; error?: string }>, 成功话: string) => {
    const r = await f();
    if (r.ok) { message.success(成功话); 刷(); }
    return r;
  };
  const 撤销 = async (r: 待确认行) => {
    const 果 = await 交(() => 撤销录音提名(r.id), "已撤销");
    if (!果.ok) message.error(果.error ?? "没成功，请稍后再试");
    return 果;
  };

  if (读错) return <div data-testid="star-pending" className="wmod wmod-pad"><SchemeBar kind="warn" label="读取失败" role="alert" actions={<SchemeAct onClick={() => { 设读错(false); 刷(); }}>重试</SchemeAct>}>没读出来，请重试</SchemeBar></div>;
  if (!行们) return <div data-testid="star-pending" className="wmod wmod-pad muted">加载中…</div>;
  return (
    <div data-testid="star-pending" className="slib-block wmod">
      {后果框}
      {行们.length === 0 ? <EmptyBlock title="没有待确认的录音" hint="被提名、还没确认的录音会列在这里" /> : 行们.map((r) => (
        <div className="slib-star-card" key={r.id} data-testid="star-row">
          <Tooltip title={r.录音名}><div className="slib-star-title">{r.录音名}</div></Tooltip>
          <p className="muted">{r.客户} · 提名人 {r.提名人} · {时间文(r.提名于)}{r.理由 ? ` · ${r.理由}` : ""}</p>
          <AudioPlayer src={`/api/attachments/${r.attachmentId}`} label={`播放 ${r.录音名}`} />
          <div className="slib-star-actions">
            {!视图中 && r.能撤销 && <InlineConfirm 问="撤销这条提名？" 是="撤销" 中性 做={() => 撤销(r)}><Button disabled={忙} data-testid="star-withdraw">撤销提名</Button></InlineConfirm>}
            {!视图中 && r.进度.我能确认 && <Button danger disabled={忙} onClick={() => 驳回(r)} data-testid="star-reject">驳回</Button>}
            {!视图中 && r.进度.我能确认 && <Button type="primary" disabled={忙} onClick={() => 开确认(r)} data-testid="star-confirm">确认并写话术</Button>}
          </div>
        </div>
      ))}
      <Modal open={!!编} title="写要点摘要，进话术库" onCancel={() => 设编(null)} okText="确认入库" cancelText="取消" confirmLoading={忙} destroyOnHidden
        onOk={() => {
          if (!编) return;
          if (!编.bizLine) return void message.error("请选业务线（内贸 / 外贸 / 通用）");
          做(() => 确认录音提名(编.id, 编.title, 编.body, 编.sceneId, 编.bizLine, 编.附言), "已确认，进话术库", () => 设编(null));
        }}>
        {编 && (<>
          <label className="slib-form-field">标题<Input value={编.title} maxLength={40} onChange={(e) => 设编({ ...编, title: e.target.value })} data-testid="star-title" /></label>
          <label className="slib-form-field">场景<Select className="slib-select-full" value={编.sceneId ?? ""} onChange={(v) => 设编({ ...编, sceneId: v || null })} options={[{ value: "", label: "未分类" }, ...场景们.map((s) => ({ value: s.id, label: s.name }))]} /></label>
          <label className="slib-form-field">业务线<Select className="slib-select-full" value={编.bizLine ?? undefined} placeholder="请选业务线" onChange={(x) => 设编({ ...编, bizLine: x })} options={[{ value: "内贸", label: "内贸" }, { value: "外贸", label: "外贸" }, { value: "通用", label: "通用" }]} /></label>
          <label className="slib-form-field">要点摘要<Input.TextArea rows={6} maxLength={2000} showCount value={编.body} onChange={(e) => 设编({ ...编, body: e.target.value })} data-testid="star-body" /></label>
          <ApproveNote 值={编.附言} 改={(v) => 设编({ ...编, 附言: v })} 忙={忙} />
          <p className="muted">不要写客户名、联系人和电话；摘要里的号码会自动打码。</p>
        </>)}
      </Modal>
    </div>
  );
}
