"use client";
/** 沟通录音（T-0519 单 3）在两个「新建沟通」表单里共用的状态 */
import { useEffect, useRef, useState } from "react";
import { App } from "antd";

/** 选中的录音跟着项目走：换了项目就不算选中 */
export function useFollowRec(projectId: string | null | undefined, 初?: string | null) {
  const [选, set选] = useState<{ projectId: string; id: string } | null>(初 && projectId ? { projectId, id: 初 } : null);
  const id = 选 && 选.projectId === projectId ? 选.id : undefined;
  return { id, 选: (新: string | null) => set选(新 && projectId ? { projectId, id: 新 } : null) };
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
