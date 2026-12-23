"use client";
/**
 * 「新建沟通」AI 录入里的三种办法：现场录、传录音、贴纪要（T-0519 单 3）。开关关着什么都不画。
 * 整理好的只往表单里填，本人核对后点保存才成为沟通；没保存的留在这里，能接着改。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Input, Popconfirm } from "antd";
import type { 沟通录音入口 } from "@/lib/enterprise/follow-rec-entry";
import { CoachRecUploadModal } from "@/app/(app)/projects/[id]/CoachRecUpload";
import { HoldToTalkPanel } from "@/components/CoachRecorder/HoldToTalkPanel";
import { 开录音面板, useRecEntry, type 录音面板参 } from "@/components/CoachRecorder/panel-store";
import type { 录音给界面 } from "@/lib/enterprise/coach-rec-db";

const 沟通录音面板 = (x: 录音面板参) => <HoldToTalkPanel {...x} 用途="沟通" />;
const 纪要最多 = 40_000;

async function 叫(url: string, 体?: unknown): Promise<string | null> {
  try {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(体 ?? {}) });
    if (r.ok) return null;
    return ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "没成功，请重试";
  } catch { return "网络断了，请重试"; }
}

const 接口 = "/api/coach-rec/follow";
async function 读入口(projectId: string | null): Promise<沟通录音入口 | null> {
  const r = await fetch(`${接口}${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`, { cache: "no-store" });
  return r.ok ? ((await r.json()) as { 口: 沟通录音入口 | null }).口 : null;
}
async function 叫整理(projectId: string, 文: string): Promise<{ ok: true; 纪要: string; 原文名: string } | { ok: false; error: string }> {
  const r = await fetch(接口, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, 文 }) });
  const 体 = await r.json();
  return r.ok ? 体 : { ok: false, error: 体.error ?? "没整理成，请重试" };
}

/** 选中的录音，改的字隔一秒存回草稿；收起时没存的补存一次 */
function useDraftSave(id: string | undefined, 内容: string, 已存: string | undefined) {
  const [错, set错] = useState<string | null>(null);
  const 待 = useRef<{ id: string; 内容: string } | null>(null);
  const 存 = useCallback(async () => {
    const x = 待.current;
    if (!x) return;
    待.current = null;
    set错(await 叫(`/api/coach-rec/${x.id}/draft`, { title: "", body: x.内容 }));
  }, []);
  useEffect(() => {
    if (!id || 已存 === undefined || 内容 === 已存 || !内容.trim()) return;
    待.current = { id, 内容 };
    const t = setTimeout(() => void 存(), 1000);
    return () => clearTimeout(t);
  }, [id, 内容, 已存, 存]);
  useEffect(() => () => void 存(), [存]);
  return 错;
}

export function FollowRecBox({ projectId, 项目名, 不能录 = null, 录音id, 选录音, 内容, 填 }: {
  projectId: string | null; 项目名: string;
  /** 这个表单上录不了的原因（贴纪要也一起灰） */
  不能录?: string | null;
  录音id: string | undefined; 选录音: (id: string | null) => void; 内容: string;
  填: (纪要: string, 原文?: File) => void;
}) {
  const [读, set读] = useState<{ 项目: string | null; 口: 沟通录音入口 | null } | null>(null);
  const [次, set次] = useState(0);
  const 刷 = useCallback(() => set次((n) => n + 1), []);
  const [传, set传] = useState<{ 续: 录音给界面 | null } | null>(null);
  const [贴, set贴] = useState(false);
  const [原文, set原文] = useState("");
  const [忙, set忙] = useState<string | null>(null);
  const [话, set话] = useState<{ 坏: boolean; 文: string } | null>(null);
  const 现项目 = useRef(projectId);
  useEffect(() => { 现项目.current = projectId; }, [projectId]);
  useRecEntry(读?.口 ? projectId : null);
  useEffect(() => {
    let 作废 = false;
    读入口(projectId).then((口) => { if (!作废) set读({ 项目: projectId, 口 }); }, () => { /* 没读到：这一块不摆，手动照填 */ });
    return () => { 作废 = true; };
  }, [projectId, 次]);
  const 口 = 读 && 读.项目 === projectId ? 读.口 : null;
  const 草稿们 = 口?.草稿们 ?? [];
  const 在整理 = 草稿们.some((d) => d.status === "转写中" || d.status === "整理中");
  useEffect(() => {
    if (!在整理) return;
    const t = setTimeout(刷, 5000);
    return () => clearTimeout(t);
  }, [在整理, 读, 刷]);

  const 选中 = 草稿们.find((d) => d.id === 录音id);
  const 存错 = useDraftSave(选中 ? 录音id : undefined, 内容, 选中?.确认?.要点);
  // 选中的（点「填进下面」，或从通知进来的）：草稿一读到就填一次
  const 填r = useRef(填);
  useEffect(() => { 填r.current = 填; });
  const 填过 = useRef<string | null>(null);
  useEffect(() => {
    if (!选中?.确认 || 填过.current === 选中.id) return;
    填过.current = 选中.id;
    if (选中.确认.要点) 填r.current(选中.确认.要点);
  }, [选中]);

  if (!口) return null;
  const 都不能 = 不能录 ?? 口.不能;
  const 录音灰 = 都不能 ?? 口.录音不能;
  const 做 = async (d: 录音给界面, 步: string) => {
    set忙(d.id); set话(null);
    const 错 = await 叫(`/api/coach-rec/${d.id}/${步}`);
    set忙(null);
    if (错) set话({ 坏: true, 文: 错 });
    else if (步 === "abandon" && d.id === 录音id) 选录音(null);
    刷();
  };
  const 开录 = (续: 录音给界面 | null) => 开录音面板({ 面板: 沟通录音面板, projectId: projectId!, 项目名, 账号: 口.账号, 续, 关: 刷, 改传文件: () => set传({ 续: null }) });
  const 整理 = async () => {
    const 项目 = projectId!, 文 = 原文;
    set忙("贴"); set话(null);
    const r = await 叫整理(项目, 文).catch(() => ({ ok: false as const, error: "没连上服务器，请重试" }));
    set忙(null);
    if (现项目.current !== 项目) return; // 等的时候换了项目：不往新项目里填
    if (!r.ok) return set话({ 坏: true, 文: r.error });
    填(r.纪要, new File([文], r.原文名, { type: "text/plain" }));
    set贴(false);
    set话({ 坏: false, 文: "已填进沟通内容，原文会存成附件。核对无误再保存" });
  };
  return (
    <div className="crec-form" data-testid="follow-rec">
      <div className="crec-acts">
        <Button size="small" disabled={!!录音灰} onClick={() => 开录(null)}>现场录</Button>
        <Button size="small" disabled={!!录音灰} onClick={() => set传({ 续: null })}>传录音</Button>
        <Button size="small" disabled={!!都不能} aria-expanded={贴 && !都不能} onClick={() => set贴((v) => !v)}>贴纪要</Button>
      </div>
      {录音灰 && <div className="crec-hint" data-testid="follow-rec-why">{录音灰}{都不能 ? "" : "。贴纪要照常能用"}</div>}
      {贴 && !都不能 && (<>
        <Input.TextArea aria-label="会议纪要" value={原文} onChange={(e) => set原文(e.target.value)} disabled={忙 === "贴"} autoSize={{ minRows: 3, maxRows: 8 }}
          placeholder="把会议纪要整段贴进来，AI 整理后填进沟通内容" />
        {原文.length > 纪要最多 && <div className="crec-warn" role="alert">超过 40,000 字，请删短一些或分两次贴</div>}
        <div className="crec-acts"><Button size="small" type="primary" loading={忙 === "贴"} disabled={!原文.trim() || 原文.length > 纪要最多} onClick={() => void 整理()}>整理并填进下面</Button></div>
      </>)}
      {!都不能 && 草稿们.map((d) => {
        const 选着 = d.id === 录音id, 忙着 = 忙 === d.id;
        return (
          <div key={d.id} className="crec-pending" data-testid="follow-rec-draft" data-status={d.status}>
            <div className="crec-pending-h"><span className="crec-file-name">{d.文件名 ?? "现场录音"}</span><span className="crec-hint">{选着 ? "会随这条沟通一起保存" : d.status}</span></div>
            {d.错 && <div className="crec-warn" role="alert">{d.错}</div>}
            {选着 && d.确认?.转写 && <details><summary>看转写文字</summary><pre className="crec-transcript-t">{d.确认.转写}</pre></details>}
            {选着 && !d.确认?.要点 && <div className="crec-hint">请在下面的沟通内容里自己写</div>}
            <div className="crec-acts">
              {d.status === "上传中" && d.sourceKind === "上传" && <Button size="small" disabled={!!录音灰} onClick={() => set传({ 续: d })}>接着传</Button>}
              {d.status === "上传中" && d.sourceKind !== "上传" && <Button size="small" loading={忙着} onClick={() => void 做(d, "finish")}>保存已传的</Button>}
              {d.status === "待提交" && <Button size="small" type="primary" loading={忙着} onClick={() => void 做(d, "submit")}>转文字并整理</Button>}
              {d.status === "待提交" && d.能补 && <Button size="small" disabled={!!录音灰} onClick={() => 开录(d)}>接着录</Button>}
              {!选着 && d.确认 && <Button size="small" type={d.确认.要点 ? "primary" : "default"} onClick={() => 选录音(d.id)}>{d.确认.要点 ? "填进下面" : "看着文字自己写"}</Button>}
              {d.status === "整理失败" && <Button size="small" loading={忙着} onClick={() => void 做(d, "retry")}>重试</Button>}
              {选着 && <Button size="small" type="text" onClick={() => { 填过.current = null; 选录音(null); }}>不带这条录音</Button>}
              {d.status !== "转写中" && d.status !== "整理中" && (
                <Popconfirm title="删掉这条录音？" description="删了不能恢复" okText="删掉" cancelText="取消" okButtonProps={{ danger: true }} onConfirm={() => 做(d, "abandon")}>
                  <Button size="small" type="text" danger disabled={忙着}>删掉</Button>
                </Popconfirm>
              )}
            </div>
          </div>
        );
      })}
      {在整理 && <div className="crec-hint">整理好会通知你，可以先关掉这个窗口</div>}
      {存错 && <div className="crec-warn" role="alert">改的字没存进录音草稿：{存错}</div>}
      {话 && <div className={话.坏 ? "crec-warn" : "crec-hint"} role={话.坏 ? "alert" : "status"}>{话.文}</div>}
      {传 && projectId && <CoachRecUploadModal 用途="沟通" projectId={projectId} 项目名={项目名} 续={传.续} 可提交 关={() => { set传(null); 刷(); }} />}
    </div>
  );
}
