"use client";

import { Fragment, type CSSProperties, type ReactNode } from "react";
import { theme } from "antd";
import { ANTD_CSS_VAR_KEY } from "@/lib/theme";

/**
 * 外壳骨架：手机和电脑共用同一个 div 和同一个 main，跨 767px 只换类名和样式（T-1131）。
 *
 * 原来两种宽度各画一棵树、标签类型不同，窗口一缩或手机一横过来，正文就整块重挂：
 * 填了一半的内容、开着的弹窗全没了；手机首次打开也要白挂一遍。
 * 两边的正文必须留在树上同一个位置，所以 共用、前、main、后 这四格的次序不能按宽度变。
 *
 * - 共用：视图条、挑人框，跨宽度不关
 * - 前 / 后：正文前后那些（顶栏、左栏、名单、AI 面板、底栏）。带 key，跨宽度整块换，两种宽度的不会串
 */
export default function ShellFrame({ 窄, 类, 样式, 正文样式, 共用, 前, 后, children }: {
  窄: boolean; 类?: string; 样式?: CSSProperties; 正文样式?: CSSProperties; 共用?: ReactNode; 前?: ReactNode; 后?: ReactNode; children: ReactNode;
}) {
  const { hashId } = theme.useToken();
  // 手机那套沿用 antd Layout / Content 的类名（样式由同在壳里的 Header 注入），逐字对照见 tests/ent-shell-frame.ui.test.ts
  const 手机类 = (头: string, 己?: string) => [头, 己, hashId, ANTD_CSS_VAR_KEY].filter(Boolean).join(" ");
  const 键 = 窄 ? "窄" : "宽";
  return (
    <div className={窄 ? 手机类("ant-layout", 类) : 类} style={样式}>
      {共用}
      <Fragment key={`前-${键}`}>{前}</Fragment>
      {/* 自己就是 <main>，里外都不能再套一层：一个文档只能有一个 main，两个会让读屏和测试都认不出正文是哪块 */}
      <main key="正文" className={窄 ? 手机类("ant-layout-content", "app-content") : "main app-content"} style={正文样式}>{children}</main>
      <Fragment key={`后-${键}`}>{后}</Fragment>
    </div>
  );
}
