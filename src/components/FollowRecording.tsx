"use client";

import { useState, type ReactNode } from "react";
import { AudioOutlined } from "@ant-design/icons";
import type { 附件 } from "@/lib/attachment-rules";
import { useViewAs } from "@/components/ViewAsContext";

const 时长字 = (毫秒: number) => { const 秒 = Math.max(1, Math.round(毫秒 / 1000)); return 秒 < 60 ? `${秒} 秒` : `${Math.floor(秒 / 60)} 分${秒 % 60 ? ` ${秒 % 60} 秒` : ""}`; };

/**
 * 沟通上已存的录音（T-0519 单 3）：就地播放、点开看转写文字；声音到期删了写明，文字还能看。
 * 谁能听、看由 /api/coach-rec/:id 判（跟沟通附件一样）；切换视图时那边一律拒，这里不摆。删钮由外面给
 */
export default function FollowRecording({ 录, 删钮 }: { 录: 附件; 删钮?: ReactNode }) {
  const 视图中 = useViewAs();
  const [开, set开] = useState(false);
  const [文, set文] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [放不出, set放不出] = useState(false);

  async function 看文字() {
    if (开) return set开(false);
    set错(null);
    if (文 !== null) return set开(true);
    set忙(true);
    try {
      const r = await fetch(`/api/coach-rec/${录.id}/status`);
      const j = (await r.json().catch(() => ({}))) as { error?: string; 录音?: { 转写?: string | null } };
      if (!r.ok || !j.录音) return set错(j.error ?? "没取到文字，刷新再试");
      set文(j.录音.转写 ?? "");
      set开(true);
    } catch {
      set错("没取到文字，请检查网络后再试");
    } finally {
      set忙(false);
    }
  }

  return (
    <div className="follow-rec" data-testid="follow-recording">
      <div className="follow-att-file">
        <AudioOutlined />
        <span className="follow-att-name">{录.name}{录.录音?.时长毫秒 ? ` · ${时长字(录.录音.时长毫秒)}` : ""}</span>
        {录.录音?.声音已删 ? <span className="muted follow-att-tip">录音已到期删除，文字保留</span>
          : 视图中 ? null
          : 录.有文件 && <audio controls preload="none" src={`/api/coach-rec/${录.id}/audio`} aria-label="播放沟通录音" onError={() => set放不出(true)} />}
        {视图中 ? <span className="muted follow-att-tip">切换视图时不能听录音、看文字</span>
          : <button type="button" className="cth-closed-toggle" aria-expanded={开} disabled={忙} onClick={() => void 看文字()}>{忙 ? "正在取…" : 开 ? "收起文字" : "看文字"}</button>}
        {删钮}
      </div>
      {放不出 && <div className="att-note att-note-err" role="alert">录音没放出来，可能刚到期或被删了，刷新看看</div>}
      {错 && <div className="att-note att-note-err" role="alert">{错}</div>}
      {开 && (文 ? <pre className="crec-transcript-t" data-testid="follow-rec-text">{文}</pre> : <div className="muted follow-att-tip">这条录音没有转写文字</div>)}
    </div>
  );
}
