"use client";

import type { ReactNode } from "react";
import { Button } from "antd";
import Rise from "./Rise";

/**
 * 空状态的那张脸，全站只有这一张；不直接用 antd 的 Empty（灰盒插图）。
 *
 * - 真没有数据：EmptyBlock，一句为什么空，能做的事放 children（按该人权限摆，没权限不传）。
 * - 筛选后没有：FilterEmpty，一行灰字加回去的路，不画成空库的样子。
 * - 没权限看、出错、404：StatePage。
 *
 * 单独一个文件：EmptyState 多一层「灌演示数据」，会带上服务端动作；只要这张脸的页面引这里。
 */
export default function EmptyBlock({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    /* 和 StatePage 同一张脸、同一个进场：空、404、出错在人眼里是一件事。
       标题、说明、按钮三拍依次进来（原型 g.empty：每拍上浮 6px，间隔一档 --stagger） */
    <div className="empty-state">
      <Rise 第几个={0} className="empty-state-t">{title}</Rise>
      {hint && <Rise 第几个={1} className="empty-state-h">{hint}</Rise>}
      {children && <Rise 第几个={2} className="empty-state-a">{children}</Rise>}
    </div>
  );
}

/** 筛出 0 条。筛选条上有「重置」的列表不传 重置（话里指过去）；没有的传进来，就地给一颗 */
export function FilterEmpty({ 话 = "没有符合条件的", 重置 }: { 话?: string; 重置?: () => void }) {
  return (
    <div className="list-none">
      {重置
        ? <>{话}，换个条件或 <Button type="link" size="small" className="list-none-go" onClick={重置}>重置筛选</Button></>
        : <>{话}，换个条件或点<span className="nowrap">「重置」</span>看全部</>}
    </div>
  );
}
