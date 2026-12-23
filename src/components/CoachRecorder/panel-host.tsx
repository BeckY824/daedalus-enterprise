"use client";
/** 录音面板挂在应用壳上的那一处（(app)/layout.tsx，T-0905）：什么时候留、什么时候收见 panel-store.ts */
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useRecPanelState, 关掉, 改, 清面板, type 现状 } from "./panel-store";

export function RecPanelHost({ 人 }: { 人: string }) {
  const { 开, 入口 } = useRecPanelState();
  const 路 = usePathname();
  const 别人的 = !!开?.账号 && 开.账号 !== 人;
  useEffect(() => { if (别人的) 改({ 开: null }); }, [别人的]);
  useEffect(() => 清面板, []);
  return 开 && !别人的 ? <OpenPanel key={开.号} 开={开} 路={路} 有入口={入口.some((x) => x.projectId === 开.projectId)} 没入口了={!入口.length} /> : null;
}

function OpenPanel({ 开, 路, 有入口, 没入口了 }: { 开: NonNullable<现状["开"]>; 路: string; 有入口: boolean; 没入口了: boolean }) {
  const { 面板: 面板件, 号: 我, 改传文件, projectId, 项目名, 续, 账号 } = 开;
  const [开时路] = useState(路);
  const [留着, set留着] = useState(false);
  const 走了 = !有入口 && 路 !== 开时路;
  const 该收起 = !留着 && (走了 || 没入口了);
  const 关 = useCallback(() => 关掉(我), [我]);
  useEffect(() => { if (该收起) 关(); }, [该收起, 关]);
  return <面板件 projectId={projectId} 项目名={项目名} 续={续} 账号={账号} 关={关} 换了项目={!有入口} 该停={走了} 报留着={set留着}
    改传文件={改传文件 && 有入口 ? () => { 关(); 改传文件(); } : undefined} />;
}
