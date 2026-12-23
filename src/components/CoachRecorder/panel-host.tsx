"use client";
/** 录音面板挂在应用壳上的那一处（(app)/layout.tsx，T-0905）：什么时候留、什么时候收见 panel-store.ts */
import { Component, useCallback, useEffect, useState, type ReactNode } from "react";
import { App } from "antd";
import { usePathname } from "next/navigation";
import { useRecPanelState, 关掉, 改, 清面板, type 现状 } from "./panel-store";

/** 面板自己出错只收掉面板：壳上的错 (app)/error.tsx 接不到，不挡住就是整页白。面板卸下时录着的照旧当作松手存下 */
class PanelBoundary extends Component<{ 出错: () => void; children: ReactNode }, { 错: boolean }> {
  state = { 错: false };
  static getDerivedStateFromError() { return { 错: true }; }
  componentDidCatch(e: unknown) {
    console.error("录音面板出错", e);
    this.props.出错();
  }
  render() { return this.state.错 ? null : this.props.children; }
}

export function RecPanelHost({ 人 }: { 人: string }) {
  const { 开, 入口 } = useRecPanelState();
  const 路 = usePathname();
  const { message } = App.useApp();
  const 别人的 = !!开?.账号 && 开.账号 !== 人;
  useEffect(() => { if (别人的) 改({ 开: null }); }, [别人的]);
  useEffect(() => 清面板, []);
  if (!开 || 别人的) return null;
  const 出错 = () => { 关掉(开.号); message.error({ content: "录音面板出错了，已经收起。刚才在录的，到这个项目的沟通记录最上面看看有没有没传完的", duration: 10 }); };
  return (
    <PanelBoundary key={开.号} 出错={出错}>
      <OpenPanel 开={开} 路={路} 有入口={入口.some((x) => x.projectId === 开.projectId)} 没入口了={!入口.length} />
    </PanelBoundary>
  );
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
