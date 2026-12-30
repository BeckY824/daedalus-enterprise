"use client";
/**
 * 教练主题的一条回复，连它的「认可」「改一句」（T-0664）。能不能点、谁认可了、改过哪几句都由服务端算好（coach-topic-db.ts），这里只画、只调动作。
 * 不弹框：改一句先在原地挑句子（只有一句的直接长出输入框）。回复原文不动，改过的那句画删除线、后面跟最新一版
 */
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { fmtDateTime } from "@/lib/utils";
import { 回复上限, 断句, type 句 } from "@/packs/coach/lib/coach-topic";
import type { 主题回复给界面 } from "@/packs/coach/lib/coach-topic-db";
import { CheckOutlined } from "@/components/icons";
import { 认可回复动作, 撤回认可动作, 改一句动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";
import { 动作出错话 } from "@/lib/stale-deploy";

/** 原文照画，把给定的几段换成别的画法（按位置升序、互不重叠） */
function 换段(body: string, 段们: (句 & { 画: ReactNode })[]): ReactNode[] {
  const out: ReactNode[] = [];
  let 到 = 0;
  for (const s of 段们) {
    out.push(body.slice(到, s.起), <span key={s.起}>{s.画}</span>);
    到 = s.起 + s.字.length;
  }
  out.push(body.slice(到));
  return out;
}

const 改后画 = (e: 主题回复给界面["改句"][number]) => (
  <>
    <span className="cth-rev">{e.改后}</span>
    <span className="cth-meta">（{e.name} 改）</span>
  </>
);

/** 改过的句子按第几句原地画删除线跟改后；那一句和存的原句对不上的单独列一行，不丢 */
function 改过的正文(body: string, 改句: 主题回复给界面["改句"]) {
  const 句们 = 断句(body);
  const 段们: (句 & { 画: ReactNode })[] = [];
  const 另列: 主题回复给界面["改句"] = [];
  for (const e of [...改句].sort((a, b) => a.句 - b.句)) {
    const s = 句们[e.句];
    if (s?.字 !== e.原句) { 另列.push(e); continue; }
    段们.push({ ...s, 画: <><del className="cth-del">{s.字}</del>{改后画(e)}</> });
  }
  return { 正文: 换段(body, 段们), 另列 };
}

export function CoachReply({ r }: { r: 主题回复给界面 }) {
  const router = useRouter();
  const 看别人 = useViewAs();
  const [改, set改] = useState<{ 选: number | null; 值: string } | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  // 连点两下时第二下进来，忙 这个状态还没重画，用 ref 挡
  const 在发 = useRef(false);
  const 跑 = async (f: () => Promise<{ ok: true } | { ok: false; error: string }>, 成了?: () => void) => {
    if (在发.current) return;
    在发.current = true;
    set忙(true);
    set错(null);
    const x = await f().catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "没成，请重试") }));
    在发.current = false;
    set忙(false);
    if (!x.ok) return set错(x.error);
    成了?.();
    router.refresh();
  };
  const 句们 = 断句(r.body);
  // 这一句现在的样子：改过就是最新改后那句
  const 现在 = (i: number) => r.改句.find((e) => e.句 === i && e.原句 === 句们[i].字)?.改后 ?? 句们[i].字;
  const 选句 = (i: number) => { set错(null); set改({ 选: i, 值: 现在(i) }); };
  const 收起 = () => { set改(null); set错(null); };
  const 开改 = () => (改 ? 收起() : 句们.length === 1 ? 选句(0) : set改({ 选: null, 值: "" }));
  const 选 = 改?.选 ?? null;
  const 能改好 = !!改 && 选 !== null && !!改.值.trim() && 改.值.trim() !== 现在(选);
  const 改框 = 改 && 选 !== null && (
    <span className="cth-edit">
      <Input.TextArea aria-label="改这一句" autoFocus maxLength={回复上限} autoSize={{ minRows: 1, maxRows: 8 }} value={改.值} disabled={忙} onChange={(e) => set改({ ...改, 值: e.target.value })} />
      <span className="cth-edit-btns">
        <Button size="small" disabled={忙} onClick={收起}>取消</Button>
        <Button size="small" type="primary" loading={忙} disabled={!能改好} onClick={() => void 跑(() => 改一句动作(r.id, 选, 句们[选].字, 改.值), 收起)}>改好</Button>
      </span>
    </span>
  );
  const { 正文, 另列 } = 改过的正文(r.body, r.改句);
  // 挑句子、改句子时画原文
  const 挑中 = 改 && 换段(r.body, 句们.map((s, i) => ({
    ...s,
    画: 选 === i ? 改框 : (
      <span role="button" tabIndex={0} className="cth-pick" onClick={() => !忙 && 选句(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!忙) 选句(i); } }}>{s.字}</span>
    ),
  })));
  return (
    <div className="cth-reply" data-testid="coach-reply" onKeyDown={(e) => { if (e.key === "Escape" && 改 && !e.nativeEvent.isComposing) { e.stopPropagation(); if (!忙) 收起(); } }}>
      <span className="cth-reply-who">↳ {r.name}{r.是负责人 ? "（负责人）" : ""}：</span>
      <span className="cth-reply-body">{挑中 ?? 正文}</span>
      <span className="cth-meta"> · {fmtDateTime(r.createdAt)}</span>
      {改 && 选 === null && <div className="cth-meta">点要改的那一句</div>}
      {另列.map((e) => <div key={e.句} className="cth-reply-body cth-edit-line">{改后画(e)}</div>)}
      {r.认可.length > 0 && <div className="cth-meta" data-testid="coach-reply-nods"><CheckOutlined /> {r.认可.map((n) => n.name).join("、")} 认可</div>}
      {r.能点评 && !看别人 && (
        <div className="cth-nod-acts">
          <Button size="small" type="text" className="cth-nod-btn" aria-pressed={r.我认可了} disabled={忙} onClick={() => void 跑(() => (r.我认可了 ? 撤回认可动作 : 认可回复动作)(r.id))}>{r.我认可了 ? "已认可" : "认可"}</Button>
          <Button size="small" type="text" className="cth-nod-btn" aria-expanded={!!改} disabled={忙} onClick={开改}>改一句</Button>
        </div>
      )}
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </div>
  );
}
