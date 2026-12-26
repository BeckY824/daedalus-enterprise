"use client";
/**
 * 「新建沟通」里贴的会议纪要原文（T-0519）：跟着这一条沟通走。每条沟通草稿有自己的编号，
 * 存、清、带回都认编号；挂没挂成附件记在表单草稿里（同一个编号），表单草稿没带回来就只摆字、不自动挂
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "@/lib/me-client";
import { Input } from "antd";
import { DraftHint } from "@/components/FormDraft";
import { 存草稿, 清草稿, 清过期草稿, 草稿全名, 读草稿 } from "@/lib/form-draft";
import type { 沟通录音入口 } from "@/lib/enterprise/follow-rec-entry";
import { 去待传, 是原文件, 读待传, 造原文件, type 待传原文 } from "./pending-original";

type 谁 = string | undefined;
/** 能不能录、没保存的录音；录音开关关着 = null */
export async function 读入口(projectId: string | null, signal?: AbortSignal): Promise<沟通录音入口 | null> {
  const r = await fetch(`/api/coach-rec/follow${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`, { cache: "no-store", signal });
  if (!r.ok) throw new Error("没读到");
  return ((await r.json()) as { 口: 沟通录音入口 | null }).口;
}
const 稿名 = (我: 谁, 号: string) => 草稿全名(我, `沟通纪要原文:${号}`);
const 入口名 = (我: 谁, 入口: string) => 草稿全名(我, `沟通纪要编号:${入口}`);
const 新沟通号 = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
function 读原文(我: 谁, 号: string): string {
  const 文 = 读草稿(稿名(我, 号))?.原文;
  return typeof 文 === "string" ? 文 : "";
}
/** 这个入口上次写到一半的那条；原文没了就当没有 */
function 读沟通号(我: 谁, 入口: string): string | null {
  const 号 = 读草稿(入口名(我, 入口))?.号;
  return typeof 号 === "string" && 读原文(我, 号) ? 号 : null;
}
function 清原文稿(我: 谁, 入口: string, 号: string) {
  清草稿(稿名(我, 号));
  // 入口这时可能已经在写另一条（别的标签）：只清记着这一条的
  if (读草稿(入口名(我, 入口))?.号 === 号) 清草稿(入口名(我, 入口));
}
/** false = 没存下：原文和「这个入口写的是哪条」缺一样，关掉再开都带不回 */
function 存原文稿(我: 谁, 入口: string, 号: string, 原文: string): boolean {
  if (!原文) { 清原文稿(我, 入口, 号); return true; }
  const 文 = 存草稿(稿名(我, 号), { 原文 }), 记号 = 存草稿(入口名(我, 入口), { 号 });
  return 文 && 记号;
}

/** 表单的附件；录音那一块只动里面的原文 */
export type 附件格 = { 们: File[]; 改: (变: (v: File[]) => File[]) => void };
/** 贴的原文当附件，重新整理的换掉上一份；空 = 拿掉 */
const 换原文附件 = (们: File[], 文: string) => [...们.filter((f) => !是原文件(f)), ...(文 ? [造原文件(文)] : [])];
type 态 = { 号: string; 原文: string; 带回了: boolean };

export function useOriginal(projectId: string | null | undefined, { 开, 入口, 附件 }: { 开: boolean; 入口: string; 附件: 附件格 }) {
  const 我 = useMe()?.id;
  const [态, set态] = useState<态>({ 号: "", 原文: "", 带回了: false });
  // 这次打开后，哪条的原文在框里露给人看过。没露过的人不知道会跟着删，不动它
  const 露过 = useRef<string | null>(null);
  // 草稿里记着挂了原文，这次却带不上（过期、清掉、开关关了）：说一句
  const [没留住, set没留住] = useState(false);
  // 本机存不下（配额满、隐私模式）：原文框旁说一句
  const [没存住, set没存住] = useState(false);
  // 带回原文时顺便问开关关没关；存的时候等它问完，关着就不带
  const 核 = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    if (!开) return;
    露过.current = null;
    for (const x of ["沟通纪要原文:", "沟通纪要编号:", "沟通纪要待传:"]) 清过期草稿(草稿全名(我, x));
    const 旧 = 读沟通号(我, 入口);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 存在 localStorage 里，打开那一刻才读得到
    set没留住(false);
    set没存住(false);
    set态(旧 ? { 号: 旧, 原文: 读原文(我, 旧), 带回了: true } : { 号: 新沟通号(), 原文: "", 带回了: false });
    return () => { 核.current = null; };
  }, [开, 入口, 我]);
  // 正在等的那次整理。换了一条沟通、换了项目、关了弹窗就作废，回来的结果不填（记在这里不记在录音框里：框会随排版重挂）
  const 票 = useRef<object | null>(null);
  useEffect(() => () => { 票.current = null; }, [开, 态.号, projectId]);
  const 改附件 = 附件.改;
  const 挂着 = 附件.们.some(是原文件);
  /** 框里改字：挂着的那份跟着换，删空就拿掉 */
  const 改 = (文: string) => {
    if (文) set没留住(false);
    else 票.current = null; // 清空了原文：等着的整理也不要了
    set态((x) => ({ ...x, 原文: 文, 带回了: x.带回了 && !!文 }));
    set没存住(!存原文稿(我, 入口, 态.号, 文));
    if (挂着) 改附件((v) => 换原文附件(v, 文));
  };
  /** 这条完了（记下、放弃、清空）：删这个编号的，框里换成新的一条。只认编号，迟到的清碰不到后来写的 */
  const 了结 = (号: string) => {
    set没留住(false);
    set没存住(false);
    清原文稿(我, 入口, 号);
    set态((x) => (x.号 === 号 ? { 号: 新沟通号(), 原文: "", 带回了: false } : x));
  };
  /** 表单草稿带回来、里面记着挂了哪条的原文：不管录音那一块摆没摆，都重新挂上 */
  const 带回 = (号: unknown) => {
    const 原文 = typeof 号 === "string" ? 读原文(我, 号) : "";
    核.current = null;
    set没留住(typeof 号 === "string" && !原文);
    // 没记着挂（表单点了「清空」也走这里）：已经挂上的拿掉
    if (typeof 号 !== "string" || !原文) { if (挂着) 改附件((v) => 换原文附件(v, "")); return; }
    set态({ 号, 原文, 带回了: true });
    改附件((v) => 换原文附件(v, 原文));
    // 留草稿以后录音开关可能关了：关着就不挂。没问到（网断）照挂，本机的字不删
    const 问 = 读入口(projectId ?? null, AbortSignal.timeout(5000)).then((口) => !口 || !!口.已关, () => false);
    核.current = 问;
    void 问.then((关了) => {
      if (!关了 || 核.current !== 问) return;
      改附件((v) => 换原文附件(v, ""));
      set没留住(true);
    });
  };
  /**
   * 点了整理：原文当场挂上，没等结果就保存、留草稿，它也跟着这一条走。回一张票，结果回来先看 还算：
   * 不算就什么都不动；没整理成，这次才挂上的拿掉
   */
  const 起整理 = () => {
    const 我的 = {}, 原挂着 = 挂着;
    票.current = 我的;
    改附件((v) => 换原文附件(v, 态.原文));
    return { 还算: () => 票.current === 我的, 没成: () => { if (!原挂着) 改附件((v) => 换原文附件(v, "")); } };
  };

  // 上一条沟通记下了、原文没存上的。带着项目记：补传途中换了项目，不列到新项目下
  const [待, set待] = useState<{ 项目: string; 们: 待传原文[] } | null>(null);
  const 读待 = useCallback((项目: string) => set待((x) => (x && x.项目 !== 项目 ? x : { 项目, 们: 读待传(我, 项目) })), [我]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 同上
    set待(开 && projectId ? { 项目: projectId, 们: 读待传(我, projectId) } : null);
  }, [开, projectId, 我]);
  return {
    ...态, 挂着, 改, 了结, 带回, 起整理, 没留住, 没存住,
    /** 带回的原文存之前再认一次：录音开关关着 = true */
    关着: async () => (await 核.current) === true,
    露了: () => { 露过.current = 态.号; },
    /** 沟通存好了。带回的原文因为录音开关关了没挂上：不删本机这份，回 true 让界面说一声 */
    存好了: async (): Promise<boolean> => {
      const 号 = 态.号, 露 = 露过.current === 号;
      if (核.current && (await 核.current) && 读原文(我, 号)) return true;
      if (号 && 露) 了结(号);
      return false;
    },
    /** 放弃、清空：只清这次露过的 */
    清露过: () => { if (态.号 && 露过.current === 态.号) 了结(态.号); },
    待传们: 待 && 待.项目 === projectId ? 待.们 : [],
    去待传: (项目: string, followUpId: string) => { 去待传(我, 项目, followUpId); 读待(项目); },
  };
}
export type 贴的原文 = ReturnType<typeof useOriginal>;

/** 贴原文的那一格：打一个字存一次；带回了上次的，上面摆一行带「清空」 */
export function OriginalInput({ 纪要, disabled }: { 纪要: 贴的原文; disabled: boolean }) {
  return (<>
    {纪要.带回了 && <DraftHint on清空={() => 纪要.改("")} />}
    <Input.TextArea aria-label="会议纪要" value={纪要.原文} onChange={(e) => 纪要.改(e.target.value)} disabled={disabled} autoSize={{ minRows: 3, maxRows: 8 }}
      placeholder="把会议纪要整段贴进来，AI 整理后填进沟通内容" />
    {纪要.没存住 && <div className="crec-warn" role="alert" data-testid="follow-orig-unsaved">这段原文没能存在这台设备上，关掉窗口会丢</div>}
  </>);
}
