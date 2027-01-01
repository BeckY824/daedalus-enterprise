"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import AudioPlayer from "@/components/AudioPlayer";
import { AudioOutlined } from "@/components/icons";
import type { 附件 } from "@/lib/attachment-rules";
import { 包没装 } from "@/lib/packs-off";

const 时长字 = (毫秒: number) => { const 秒 = Math.max(1, Math.round(毫秒 / 1000)); return 秒 < 60 ? `${秒} 秒` : `${Math.floor(秒 / 60)} 分${秒 % 60 ? ` ${秒 % 60} 秒` : ""}`; };

/**
 * 沟通上已存的录音（T-0519 单 3）：就地播放、点开看转写文字；声音到期删了写明，文字还能看。
 * 谁能听、看由 /api/coach-rec/:id 判（跟沟通附件一样，切换视图时也能听、看，不能删）。
 * 没装教练包（T-1864）：录音接口全是 404，只列名字，听、看文字、删都不出；停付费照常。
 * 能不能删由外面定：有声音的进播放条「⋯」（删），声音没了的还是行尾删钮（删钮）
 */
export default function FollowRecording({ 录, 删, 删钮 }: { 录: 附件; 删?: ComponentProps<typeof AudioPlayer>["删"]; 删钮?: ReactNode }) {
  const [开, set开] = useState(false);
  const [文, set文] = useState<string | null>(null);
  const [没转成, set没转成] = useState(false);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);

  async function 看文字() {
    if (开) return set开(false);
    set错(null);
    if (文 !== null) return set开(true);
    set忙(true);
    try {
      const r = await fetch(`/api/coach-rec/${录.id}/status`);
      const j = (await r.json().catch(() => ({}))) as { error?: string; 录音?: { 转写?: string | null; 没转成?: boolean } };
      if (!r.ok || !j.录音) return set错(j.error ?? "没取到文字，刷新再试");
      set文(j.录音.转写 ?? "");
      set没转成(!!j.录音.没转成);
      set开(true);
    } catch {
      set错("没取到文字，请检查网络后再试");
    } finally {
      set忙(false);
    }
  }

  const 名字 = <span className="follow-att-name">{录.name}{录.录音?.时长毫秒 ? ` · ${时长字(录.录音.时长毫秒)}` : ""}</span>;
  if (包没装("教练")) return <div className="follow-rec" data-testid="follow-recording"><div className="follow-att-file"><AudioOutlined />{名字}</div></div>;

  const 文字钮 = <button type="button" className="cth-closed-toggle" aria-expanded={开} disabled={忙} onClick={() => void 看文字()}>{忙 ? "正在取…" : 开 ? "收起文字" : "看文字"}</button>;
  return (
    <div className="follow-rec" data-testid="follow-recording">
      {录.有文件 && !录.录音?.声音已删 ? (
        <AudioPlayer src={`/api/coach-rec/${录.id}/audio`} label="播放沟通录音" name={录.name} durationMs={录.录音?.时长毫秒} 删={删} extra={文字钮} />
      ) : (
        <div className="follow-att-file">
          <AudioOutlined />
          {名字}
          {录.录音?.声音已删 && <span className="muted follow-att-tip">录音已到期删除，文字保留</span>}
          {文字钮}
          {删钮}
        </div>
      )}
      {错 && <div className="att-note att-note-err" role="alert">{错}</div>}
      {开 && (文 ? <pre className="crec-transcript-t" data-testid="follow-rec-text">{文}</pre> : <div className="muted follow-att-tip">{没转成 ? "这条录音没转成文字" : "这条录音没有转写文字"}</div>)}
    </div>
  );
}
