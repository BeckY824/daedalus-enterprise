"use client";
/**
 * 全局 AI 面板里那一包对话的加载壳：分包下载 + 出错兜底（12-10，速度闸门后补）。
 * AiDock 挂在布局层，(app)/error.tsx 接不住它的错；分包加载失败（断网、重新部署后旧分包 404 / ChunkLoadError）
 * 不兜底会整页「Application error」。这里只让**面板**显示失败 + 重试，页面其余照常。
 * 重试 = 重新 import（换一个新的 lazy，失败过的 lazy 会一直记着失败）；仍失败就提示刷新页面。
 */
import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";

type 加载器<P> = () => Promise<{ default: ComponentType<P> }>;

class 边界 extends Component<{ 重试: () => void; 次数: number; children: ReactNode }, { 错: boolean }> {
  state = { 错: false };
  static getDerivedStateFromError() { return { 错: true }; }
  render() {
    if (!this.state.错) return this.props.children;
    return (
      <div className="dock-load-fail" role="alert">
        <span>对话加载失败</span>
        {this.props.次数 > 0 && <span>仍未成功，请刷新页面</span>}
        <button type="button" onClick={() => { this.setState({ 错: false }); this.props.重试(); }}>重试</button>
      </div>
    );
  }
}

/** 对话那一包出来（首次或重试成功）后通知一次：放在 Suspense 里，挂起时不提交，所以它的 effect 正好晚于对话 DOM */
function ChatReady({ 回调 }: { 回调?: () => void }) {
  useEffect(() => { 回调?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- 只在出来那一刻通知一次
  return null;
}

export default function LazyChat<P extends object>({ 加载, 属性, 就绪 }: { 加载: 加载器<P>; 属性: P; /** 对话出来后调一次（浮窗靠它把光标放进输入框） */ 就绪?: () => void }) {
  const [次数, set次数] = useState(0);
  // 每次重试换一个新的 lazy：同一个 lazy 失败后会一直抛同一个错
  const [Chat, setChat] = useState(() => lazy(加载));
  return (
    <边界 次数={次数} 重试={() => { set次数((n) => n + 1); setChat(() => lazy(加载)); }}>
      <Suspense fallback={<div className="dock-load" role="status">正在打开…</div>}>
        <Chat {...(属性 as P & object)} />
        <ChatReady 回调={就绪} />
      </Suspense>
    </边界>
  );
}
