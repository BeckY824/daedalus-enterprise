"use client";

import React from "react";

/**
 * 设置页一页连续里每一段的错误边界：某一段挂载时抛错（读回来的形状不对、渲染出错），
 * 只这一段显示「这一栏没加载出来」+ 重试，别的段照常。不吞报错：componentDidCatch 里 console.error 留着。
 */
export default class SegBoundary extends React.Component<
  { 栏?: string; children: React.ReactNode },
  { 错: boolean; 次: number }
> {
  state = { 错: false, 次: 0 };
  static getDerivedStateFromError() {
    return { 错: true };
  }
  componentDidCatch(e: unknown) {
    console.error(`设置页「${this.props.栏 ?? ""}」这一栏出错`, e);
  }
  render() {
    if (this.state.错) {
      return (
        <div className="set-sec-err" role="alert" data-testid={`seg-err-${this.props.栏 ?? ""}`}>
          这一栏没加载出来，刷新再试{" "}
          <button type="button" className="sw-link" onClick={() => this.setState((s) => ({ 错: false, 次: s.次 + 1 }))}>重试</button>
        </div>
      );
    }
    return <React.Fragment key={this.state.次}>{this.props.children}</React.Fragment>;
  }
}
