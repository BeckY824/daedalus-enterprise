"use client";
/**
 * 「新建沟通」AI 录入里的三种办法：现场录、传录音、贴纪要（T-0519 单 3）。开关关着什么都不画。
 * 整理好的只往表单里填，本人核对后点保存才成为沟通；没保存的留在这里，能接着改。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "antd";
import type { 沟通录音入口 } from "@/lib/enterprise/follow-rec-entry";
import { CoachRecUploadModal } from "@/components/CoachRecorder/CoachRecUpload";
import { HoldToTalkPanel } from "@/components/CoachRecorder/HoldToTalkPanel";
import { 开录音面板, useRecEntry, type 录音面板参 } from "@/components/CoachRecorder/panel-store";
import { 建浏览器片存储, 有存不下记号, 清存不下记号, 尾丢话, type 片存储 } from "@/components/CoachRecorder/chunk-store";
import { 占录音锁, 别窗在录 } from "@/components/CoachRecorder/rec-lock";
import { 读本机片, 续传本机片 } from "@/components/CoachRecorder/stash-resume";
import { 查服务端状态 } from "@/components/CoachRecorder/stash-sweep";
import { useRouter } from "next/navigation";
import type { 带回录音 } from "./use-follow-rec";
import { 传原文, type 待传原文 } from "./pending-original";
import { OriginalInput, 读入口, type 贴的原文 } from "./use-original";
import { 录音每片毫秒 } from "@/lib/enterprise/recording/rec";
import type { 录音给界面 } from "@/lib/enterprise/recording/rec-db";
import InlineConfirm from "@/components/InlineConfirm";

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
const 别窗在录话 = "另一个标签正在录或正在传这条，等它完了再点";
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
  /** 还没发出去的那份不要了（重试识别：别拿人写的字盖掉新认出来的） */
  const 弃 = useCallback(() => { 待.current = null; }, []);
  return { 错, 弃 };
}

/** 「保存已传的」没直接保存、要人选：声音会少多少。能再试 = 本机还有片（或没读出来）；有已传 = 服务器上有能保存的 */
type 保存问 = { id: string; 文: string; 能再试: boolean; 新段有片: boolean; 有已传: boolean };
type 保存果 = { 问: 保存问 } | { 坏: boolean; 文: string } | null;

/**
 * 保存录着断掉的那条：别的标签在录的不动；本机没传完的先传上去再结束；传不成、读不出、或这台设备上没有片，都先问（不问 = 第二次点「就用已传的」）。
 * 从续传到结束一直占着这条录音的锁，别的标签这时点不动它。
 */
async function 保存已传(d: 录音给界面, 账号: string, 项目: string, 库: 片存储 | null, 就用: 保存问 | null): Promise<保存果> {
  if (await 别窗在录(d.id)) return { 坏: true, 文: 别窗在录话 };
  const 放 = await 占录音锁(d.id);
  try {
    let 新段有片 = 就用?.新段有片 || d.已收片.some((x) => x.段 > d.段数);
    const 问 = (文: string, 能再试: boolean): 保存果 => ({ 问: { id: d.id, 文, 能再试, 新段有片, 有已传: 新段有片 || d.段数 > 0 } });
    if (!就用) {
      let 组: Awaited<ReturnType<typeof 读本机片>>;
      try { 组 = await 读本机片(库, 账号, d.id); } catch { return 问("读不出这台设备上有没有没传完的录音，现在保存可能会少一截", true); }
      if (组) {
        const r = await 续传本机片({ 库, 账号, 项目, 令牌: d.令牌 ?? undefined, 组 });
        新段有片 ||= r.已传片 > 0;
        if (!r.成) {
          if (r.错码 === 409 && (await 查服务端状态(d.id)) === "不在上传中") return { 坏: true, 文: `${r.为什么}。没传上去的还留在这台设备上` };
          const 差 = 组.片数 - r.已传片;
          const 约 = d.sourceKind === "网页录" ? `（最多约 ${(差 * 录音每片毫秒) / 1000} 秒）` : "";
          return 问(`${r.为什么}，还有 ${差} 小段没传上去${约}。就用已传的，这几小段就不要了`, true);
        }
      } else if (新段有片 || d.段数 > 0) {
        return 问("这台设备上没有没传完的录音。如果是在别的设备上录的，那边没传完的不会带上", false);
      }
    }
    if (!新段有片 && d.段数 === 0) return { 坏: true, 文: "这条还没有声音传上来，没有可保存的" };
    const 错 = await 叫(`/api/coach-rec/${d.id}/${新段有片 ? "finish" : "drop"}`);
    if (错) return { 坏: true, 文: 错 };
    const 尾 = 尾丢话(账号, d.id) ?? (有存不下记号(账号, d.id) ? "最后一小段没存上" : null);
    if (就用) await 库?.清录音(账号, d.id).catch(() => {}); // 问过了：没传上去的不要了
    清存不下记号(账号, d.id);
    return 尾 ? { 坏: false, 文: `${尾}，时长可能偏短` } : null;
  } finally { 放(); }
}

export function FollowRecBox({ projectId, 项目名, 不能录 = null, 录音id, 选录音, 内容, 填, 纪要, 带, 选到 }: {
  projectId: string | null; 项目名: string;
  /** 这个表单上录不了的原因（贴纪要也一起灰） */
  不能录?: string | null;
  录音id: string | undefined; 选录音: (id: string | null) => void; 内容: string;
  填: (文: string) => void;
  /** useFollowRec 的 纪要：贴的原文，跟着这一条沟通走 */
  纪要: 贴的原文;
  /** 选中的录音变了（T-1427：发生时间默认录音那一刻） */
  选到?: (d: 录音给界面 | null) => void;
  /** useFollowRec 的 带：选中的录音是草稿带回来的，要核还在不在 */
  带?: 带回录音;
}) {
  const router = useRouter();
  const [读, set读] = useState<{ 项目: string | null; 口: 沟通录音入口 | null } | null>(null);
  const [次, set次] = useState(0);
  const 刷 = useCallback(() => set次((n) => n + 1), []);
  const [传, set传] = useState<{ 续: 录音给界面 | null } | null>(null);
  const [贴, set贴] = useState(false);
  const { 号, 原文, 露了 } = 纪要;
  // 带回了上次的原文就展开；这条完了换成新的一条，跟着收起
  const [摆的号, set摆的号] = useState("");
  if (摆的号 !== 号) { set摆的号(号); set贴(!!原文); }
  const 框 = useRef<HTMLDivElement>(null);
  // 每次画完看一眼：框里有字且真的看得见（藏着的没有尺寸）才记
  useEffect(() => { if (原文 && 框.current?.querySelector("textarea[aria-label='会议纪要']")?.getClientRects().length) 露了(); });
  const [忙, set忙] = useState<string | null>(null);
  const [话, set话] = useState<{ 坏: boolean; 文: string } | null>(null);
  const [问, set问] = useState<保存问 | null>(null);
  const [在存, set在存] = useState<string | null>(null);
  const 片库 = useRef<片存储 | null>(null);
  const 现项目 = useRef(projectId);
  useEffect(() => { 现项目.current = projectId; }, [projectId]);
  useRecEntry(读?.口 && !读.口.已关 ? projectId : null);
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
  useEffect(() => { 选到?.(选中 ?? null); }, [选中?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { 错: 存错, 弃: 弃存 } = useDraftSave(选中 ? 录音id : undefined, 内容, 选中?.确认?.要点);
  // 选中的（点「填进下面」，或从通知进来的）：草稿一读到就填一次
  const 填r = useRef(填), 内容r = useRef(内容);
  useEffect(() => { 填r.current = 填; 内容r.current = 内容; });
  const 曾填 = useRef(new Set<string>()); // 填过又拿掉、再选回来：改过的字里还留着纪要的句子就不再接一份（T-1610）
  const 填过 = useRef<string | null>(null);
  // T-1426 选着的那条点了重试：先放开（不往它上面存字），认好了框里还空着才重新选上、自动填；写了字就留给「填进下面」
  const 重试过 = useRef<string | null>(null); // 重试出来的要点不在草稿带回的字里
  const 等重试 = useRef<{ id: string; 旧: typeof 读 } | null>(null);
  useEffect(() => {
    const x = 等重试.current;
    if (!x || 读 === x.旧) return;
    const d = 读?.口?.草稿们.find((y) => y.id === x.id);
    if (d?.status === "转写中" || d?.status === "整理中") return;
    等重试.current = null;
    if (!d || 录音id) return;
    if (d.status === "整理失败") 填过.current = d.id;
    else if (内容.trim()) return;
    选录音(d.id);
  }, [读, 录音id, 内容, 选录音]);
  useEffect(() => {
    if (!选中?.确认 || 填过.current === 选中.id) return;
    填过.current = 选中.id;
    // 草稿带回来的：要点已经在带回的字里（人可能改过），不再填
    const { id, 确认: { 要点 } } = 选中;
    if (!要点 || (id === 带?.id && 重试过.current !== id)) return;
    if (曾填.current.has(id) && 要点.split("\n").some((句) => 句.trim().length > 5 && 内容r.current.includes(句.trim()))) return;
    曾填.current.add(id);
    填r.current(要点);
  }, [选中, 带?.id]);

  const 都不能 = 不能录 ?? 口?.不能;
  // 草稿带回来的录音：名单读到了、里面没有它（删了、过期、随别的沟通存了），取消选中、说一句
  const 带r = useRef(带);
  useEffect(() => { 带r.current = 带; });
  const 带回id = 带?.id ?? null;
  useEffect(() => {
    if (带回id && 读 && 读.项目 === projectId && (读.口?.已关 || !读.口?.草稿们.some((d) => d.id === 带回id))) 带r.current?.没了();
  }, [带回id, 读, projectId]);
  const 没带上话 = (带?.没带上 || 纪要.没留住) && (<>
    {带?.没带上 && <div className="crec-warn" role="alert" data-testid="follow-rec-gone">上次选的录音已经用不了（删了、过期或已随别的沟通保存），这次不会带上</div>}
    {纪要.没留住 && <div className="crec-warn" role="alert" data-testid="follow-orig-gone">上次贴的会议纪要原文用不了了（过期、清掉或功能已关），这次不会存成附件</div>}
  </>);
  if (!口) return 没带上话 ? <div className="crec-form">{没带上话}</div> : null;
  const 补传 = async (x: 待传原文) => {
    const 项目 = projectId!;
    set忙(x.followUpId); set话(null);
    const 错 = await 传原文(x, true);
    set忙(null);
    if (!错) { 纪要.去待传(项目, x.followUpId); router.refresh(); } // 刷新：那条沟通上马上看得到附件
    if (现项目.current !== 项目) return;
    set话(错 ? { 坏: true, 文: `原文还是没存上：${错}` } : { 坏: false, 文: "原文已补存到上次那条沟通" });
  };
  const 录音灰 = 都不能 ?? 口.录音不能;
  const 做 = async (d: 录音给界面, 步: string) => {
    set忙(d.id); set话(null);
    const 删 = 步 === "abandon";
    // 删的只是没存的草稿：已经挂上沟通的，服务端按 只删草稿 拒掉
    const 错 = 删 && d.status === "上传中" && (await 别窗在录(d.id)) ? 别窗在录话 : await 叫(`/api/coach-rec/${d.id}/${步}`, 删 ? { 只删草稿: true } : undefined);
    set忙(null);
    if (错) set话({ 坏: true, 文: 错 });
    else if (步 === "retry" && d.id === 录音id) { 弃存(); 等重试.current = { id: d.id, 旧: 读 }; 重试过.current = d.id; 曾填.current.delete(d.id); 填过.current = null; 选录音(null); }
    else if (删 && d.id === 录音id) 选录音(null);
    刷();
  };
  const 删钮 = (d: 录音给界面) => (
    <InlineConfirm 问="删掉这条录音？删了不能恢复" 是="删掉" 做={() => 做(d, "abandon")}>
      <Button size="small" type="text" danger disabled={忙 === d.id}>删掉</Button>
    </InlineConfirm>
  );
  if (口.已关) return (
    <div ref={框} className="crec-form" data-testid="follow-rec">
      {没带上话}
      <div className="crec-hint">沟通录音现在没开放。之前没保存的录音可以删掉{!口.留旧 && "，不删的满 7 天自动删除"}</div>
      {草稿们.map((d) => (
        <div key={d.id} className="crec-pending" data-testid="follow-rec-draft" data-status={d.status}>
          <div className="crec-pending-h"><span className="crec-file-name">{d.文件名 ?? "现场录音"}</span><span className="crec-hint">{d.status}</span></div>
          <div className="crec-acts">{删钮(d)}</div>
        </div>
      ))}
      {话 && <div className={话.坏 ? "crec-warn" : "crec-hint"} role={话.坏 ? "alert" : "status"}>{话.文}</div>}
    </div>
  );
  const 保存 = async (d: 录音给界面, 就用: 保存问 | null = null) => {
    set忙(d.id); set在存(d.id); set话(null); set问(null);
    片库.current ??= 建浏览器片存储();
    const 果 = await 保存已传(d, 口.账号, projectId!, 片库.current, 就用).catch((): 保存果 => ({ 坏: true, 文: "没保存上，请重试" }));
    set忙(null); set在存(null);
    if (果 && "问" in 果) set问(果.问);
    else set话(果);
    刷();
  };
  const 开录 = (续: 录音给界面 | null) => 开录音面板({ 面板: 沟通录音面板, projectId: projectId!, 项目名, 账号: 口.账号, 续, 关: 刷, 改传文件: () => set传({ 续: null }) });
  const 整理 = async () => {
    const 票 = 纪要.起整理();
    set忙("贴"); set话(null);
    const r = await 叫整理(projectId!, 原文).catch(() => ({ ok: false as const, error: "没连上服务器，请重试" }));
    set忙(null);
    if (!票.还算()) return; // 等的时候保存、放弃、关掉或换了项目：不往后来的表单里填
    if (!r.ok) { 票.没成(); return set话({ 坏: true, 文: r.error }); }
    填(r.纪要); // 草稿不清：原文真存上之前，关掉、刷新都还在
    set贴(false);
    set话({ 坏: false, 文: "已填进沟通内容，原文会存成附件。核对无误再保存" });
  };
  return (
    <div ref={框} className="crec-form" data-testid="follow-rec">
      <div className="crec-acts">
        <Button size="small" disabled={!!录音灰} onClick={() => 开录(null)}>现场录</Button>
        <Button size="small" disabled={!!录音灰} onClick={() => set传({ 续: null })}>传录音</Button>
        <Button size="small" disabled={!!都不能} aria-expanded={贴 && !都不能} onClick={() => set贴((v) => !v)}>贴纪要</Button>
      </div>
      {没带上话}
      {纪要.待传们.map((x) => (
        <div key={x.followUpId} className="crec-pending" data-testid="follow-rec-unsent">
          <div className="crec-warn">上次那条沟通已记下，会议纪要原文没存上，还留在这台电脑上</div>
          <div className="crec-acts">
            <InlineConfirm 问="不要这份原文？删了不能恢复" 是="不要了" 做={() => { 纪要.去待传(projectId!, x.followUpId); }}>
              <Button size="small" type="text" danger disabled={忙 === x.followUpId}>不要了</Button>
            </InlineConfirm>
            <Button size="small" type="primary" loading={忙 === x.followUpId} onClick={() => void 补传(x)}>再传一次</Button>
          </div>
        </div>
      ))}
      {录音灰 && <div className="crec-hint" data-testid="follow-rec-why">{录音灰}{都不能 ? "" : "。贴纪要照常能用"}</div>}
      {贴 && !都不能 && (<>
        <OriginalInput 纪要={纪要} disabled={忙 === "贴"} />
        {原文.length > 纪要最多 && <div className="crec-warn" role="alert">超过 40,000 字，请删短一些或分两次贴</div>}
        <div className="crec-acts"><Button size="small" type="primary" loading={忙 === "贴"} disabled={!原文.trim() || 原文.length > 纪要最多} onClick={() => void 整理()}>整理并填进下面</Button></div>
      </>)}
      {!都不能 && 草稿们.map((d) => {
        const 选着 = d.id === 录音id, 忙着 = 忙 === d.id;
        const 问着 = d.status === "上传中" && 问?.id === d.id ? 问 : null;
        return (
          <div key={d.id} className="crec-pending" data-testid="follow-rec-draft" data-status={d.status}>
            <div className="crec-pending-h"><span className="crec-file-name">{d.文件名 ?? "现场录音"}</span><span className="crec-hint">{!选着 ? d.status : d.status === "转写中" || d.status === "整理中" ? "还在识别，识别好才能一起保存" : "会随这条沟通一起保存"}</span></div>
            {d.错 && <div className="crec-warn" role="alert">{d.错}</div>}
            {选着 && d.确认?.转写 && <details><summary>看转写文字</summary><pre className="crec-transcript-t">{d.确认.转写}</pre></details>}
            {选着 && !d.确认?.要点 && <div className="crec-hint">请在下面的沟通内容里自己写</div>}
            {在存 === d.id && <div className="crec-hint" role="status">正在保存，没传完的会先传上去</div>}
            {问着 && <div className="crec-warn" role="alert" data-testid="follow-rec-ask">{问着.文}</div>}
            <div className="crec-acts">
              {d.status === "上传中" && d.sourceKind === "上传" && <Button size="small" disabled={!!录音灰} onClick={() => set传({ 续: d })}>接着传</Button>}
              {d.status !== "转写中" && d.status !== "整理中" && 删钮(d)}
              {选着 && <Button size="small" type="text" onClick={() => { 填过.current = null; 选录音(null); }}>不带这条录音</Button>}
              {d.status === "整理失败" && <Button size="small" loading={忙着} onClick={() => void 做(d, "retry")}>重试</Button>}
              {d.status === "上传中" && d.sourceKind !== "上传" && !问着 && <Button size="small" loading={忙着} onClick={() => void 保存(d)}>保存已传的</Button>}
              {d.status === "待提交" && d.能补 && <Button size="small" disabled={!!录音灰} onClick={() => 开录(d)}>接着录</Button>}
              {问着?.有已传 && <Button size="small" onClick={() => void 保存(d, 问着)}>就用已传的</Button>}
              {问着 && (问着.能再试 ? <Button size="small" type="primary" onClick={() => void 保存(d)}>再试</Button> : <Button size="small" onClick={() => set问(null)}>先不保存</Button>)}
              {d.status === "待提交" && <Button size="small" type="primary" loading={忙着} onClick={() => void 做(d, "submit")}>转文字并整理</Button>}
              {!选着 && d.确认 && <Button size="small" type={d.确认.要点 ? "primary" : "default"} onClick={() => 选录音(d.id)}>{d.确认.要点 ? "填进下面" : "看着文字自己写"}</Button>}
            </div>
          </div>
        );
      })}
      {在整理 && <div className="crec-hint">整理好会通知你，可以先关掉这个窗口</div>}
      {存错 && <div className="crec-warn" role="alert">改的字没存进录音草稿：{存错}</div>}
      {话 && <div className={话.坏 ? "crec-warn" : "crec-hint"} role={话.坏 ? "alert" : "status"}>{话.文}</div>}
      {传 && projectId && <CoachRecUploadModal 用途="沟通" projectId={projectId} 项目名={项目名} 续={传.续} 已有={草稿们} 可提交 关={() => { set传(null); 刷(); }} />}
    </div>
  );
}
