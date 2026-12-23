"use client";
/** 沟通录音（T-0519 单 3）在两个「新建沟通」表单里共用的状态 */
import { useEffect, useRef, useState } from "react";
import { App } from "antd";
import { useMe } from "@/lib/me-client";
import { 草稿全名, 清草稿 } from "@/lib/form-draft";

/** 贴的会议纪要原文按项目留草稿 */
export const 纪要稿键 = (projectId: string) => `沟通纪要原文:${projectId}`;
/** 第几次叫清、清的是哪个项目的：录音框摆着的话，框里的字跟着清 */
export type 清纪要 = { 次: number; 项目: string | null; 露了?: (项目: string) => void };

/** 选中的录音跟着项目走：换了项目就不算选中。有框 = 这张表单摆录音框（改老记录、记任务的不摆，清不到别处贴的原文） */
export function useFollowRec(projectId: string | null | undefined, 初?: string | null, 有框 = true) {
  const 我 = useMe();
  const [清, set清] = useState<清纪要>({ 次: 0, 项目: null });
  const [选, set选] = useState<{ projectId: string; id: string } | null>(初 && projectId ? { projectId, id: 初 } : null);
  const id = 选 && 选.projectId === projectId ? 选.id : undefined;
  // 弹窗开的动画走完了没有：选着录音关掉再开，录音那块会自己先填一次，不算人动手——算了草稿就不带回，人写的下一步会丢（T-0519）
  const 开完 = useRef(false);
  // 这次打开表单后，哪些项目的纪要原文在框里露给人看过（或填过）。没露过的草稿人不知道会跟着删，不动它
  const 露过 = useRef(new Set<string>());
  const [露了] = useState(() => (项目: string) => { 露过.current.add(项目); });
  /** 沟通存好、人点放弃、清空表单草稿：同项目、这次露过的原文一起清。只是关掉不调 */
  const 清原文 = () => {
    if (!有框 || !projectId || !露过.current.has(projectId)) return;
    清草稿(草稿全名(我?.id, 纪要稿键(projectId)));
    set清((x) => ({ 次: x.次 + 1, 项目: projectId }));
  };
  return { 清: { ...清, 露了 }, 清原文, id, 选: (新: string | null) => set选(新 && projectId ? { projectId, id: 新 } : null), 记开完: (开了: boolean) => { 开完.current = 开了; if (!开了) 露过.current.clear(); }, 开完了: () => 开完.current };
}

/** 录音那一块摆出来过就只藏不卸：卸了重挂会把旧纪要再填一遍。选着录音时手动也露着，看得到会带哪条 */
export function useShownOnce(现在: boolean) {
  const [过, set过] = useState(现在);
  if (现在 && !过) set过(true);
  return 过 || 现在;
}

/** 整理好的填进沟通内容：空的直接填，写过的接在后面，已经有了不重复 */
export const 并内容 = (原: string, 新: string) => (!新 || 原.includes(新) ? 原 : 原.trim() ? `${原.trimEnd()}\n${新}` : 新);
/** 纪要里明说了的下一步；没说 = 空 */
export const 纪要下一步 = (文: string) => /^下一步：(.+)$/m.exec(文)?.[1].trim() ?? "";
/** 贴的原文当附件，重新整理的换掉上一份 */
export const 换原文附件 = (们: File[], 原文?: File) => (原文 ? [...们.filter((f) => f.name !== 原文.name), 原文] : 们);

/**
 * 「整理好了」通知 ?frec=<编号>：能填就开弹窗，不能填说一句；认完把参数去掉。
 * 参 = 页面 useSearchParams 里的 frec：已经停在这个项目页时点通知，页面不重挂，靠它变了再认一次
 */
export function useFrec(projectId: string, 参: string | null, 开: () => void) {
  const { modal } = App.useApp();
  const [号, set号] = useState<string | null>(null);
  const 开r = useRef(开);
  useEffect(() => { 开r.current = 开; });
  useEffect(() => {
    const 来 = new URL(window.location.href).searchParams.get("frec");
    if (!来) return;
    let 作废 = false;
    // 第一个参数必须是 null：原样传 history.state，Next 不同步路由，useSearchParams 还留着 frec，再点同一条就不认（同 GiveUpBanner）
    const 去参 = () => { const u = new URL(window.location.href); u.searchParams.delete("frec"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); };
    fetch(`/api/coach-rec/follow?${new URLSearchParams({ projectId, frec: 来 })}`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(); return ((await r.json()) as { 话: string | null }).话; })
      .catch(() => "没读到这条录音，请刷新重试").then((话) => {
      if (作废) return;
      去参();
      if (话) { modal.info({ title: "打不开这条录音", content: 话, okText: "知道了" }); return; }
      set号(来);
      开r.current();
    });
    return () => { 作废 = true; };
  }, [projectId, 参, modal]);
  return { 号, 清: () => set号(null) };
}
