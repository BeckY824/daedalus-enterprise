"use client";

import { Button } from "antd";
import Rise from "./Rise";

/**
 * 出错、404、空——这三种「页面上没有正文」的状态长同一个样子。
 *
 * 规矩是一样的三件事：**发生了什么、为什么、接下来做什么**，外加一个能点的动作。
 * 「页面出错了」「404」「暂无数据」这类只说了第一件，剩下两件留给人猜。
 *
 * 样式直接借空状态那一套（.empty-state），所以四态在视觉上是一件事，
 * 不是三个人各画一个。空状态本身在 components/EmptyState.tsx——
 * 它多一层「灌演示数据」的判断，不并进来。
 */
/**
 * 说明按句断开（设计语言 D5 · M12-a）：每句一个 .sp-sent，一句一行、句里只在标点处折（「不正确」不拆成两行），
 * 一句比一行还长才在句中断
 */
function 按句(说明: React.ReactNode): React.ReactNode {
  if (typeof 说明 !== "string") return 说明;
  const 句们 = 说明.match(/[^。！？]+[。！？]?/g) ?? [说明];
  return 句们.map((x, i) => <span key={i} className="sp-sent">{x}</span>);
}

export default function StatePage({
  标题,
  说明,
  动作,
  次动作,
  附注,
}: {
  标题: string;
  /** 一句话说清：发生了什么、为什么、接下来做什么 */
  说明: React.ReactNode;
  /** loading：点了之后原地转圈（出错页「重试」，原型 st.error） */
  动作?: { label: string; onClick?: () => void; href?: string; loading?: boolean };
  次动作?: { label: string; onClick?: () => void; href?: string };
  /** 错误编号这类给管理员看的东西 */
  附注?: React.ReactNode;
}) {
  return (
    /* 空、404、出错这三张脸都是「没有正文」的结果，它们出现时页面往往刚等过一会儿。
       托一下再出现，比直接砸在屏幕中央温和——人第一眼要读的是那句说明，不是一次闪现。
       整页都是它：灰底 + 一个圆角白块，同别的页（T-0919），调用处不用再包 */
    <div className="wmod-page state-page"><div className="wmod empty-state">
      <Rise 第几个={0} className="empty-state-t">{标题}</Rise>
      <Rise 第几个={1} className="empty-state-h">{按句(说明)}</Rise>
      <Rise 第几个={2} className="empty-state-a">
        {次动作 && (
          <Button href={次动作.href} onClick={次动作.onClick}>
            {次动作.label}
          </Button>
        )}
        {动作 && (
          <Button type="primary" href={动作.href} onClick={动作.onClick} loading={动作.loading}>
            {动作.label}
          </Button>
        )}
      </Rise>
      {附注 && <Rise 第几个={3} className="empty-state-h" style={{ marginTop: 12 }}>{附注}</Rise>}
    </div></div>
  );
}
