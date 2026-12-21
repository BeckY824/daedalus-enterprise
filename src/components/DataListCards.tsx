"use client";

import { isValidElement, type ReactNode } from "react";
import { Checkbox } from "antd";
import type { TableProps } from "antd/es/table";
import type { 列 as 列定义 } from "./DataList";

// 手机宽（< 768）DataList 的轻卡片（P3-4）和卡片上的勾选（T-0736）。勾选状态、批量条都在 DataList 里，这里只管画和点

/** 手机宽卡片里一格从哪来：写列键（用那一列的 render）或直接给函数；列键找不到的格不画，函数返回空的画「—」 */
export type 卡格<T> = string | ((r: T) => ReactNode);
/** 手机宽（< 768）名单改成一行一张轻卡片（P3-4）：名字（一行省略）+ 节点胶囊 + 负责人 + 最近跟进，点卡进详情；电脑宽照旧表格 */
export type 手机卡<T> = {
  名: 卡格<T>; 节点?: 卡格<T>; 负责人?: 卡格<T>; 跟进?: 卡格<T>; 操作?: 卡格<T>;
  /** 给了（且表格有 批量）：手机宽能按「选择」进入勾选，底部条摆这里给的按钮。勾选、跨页全选和电脑宽是同一份；清空 = 清掉并退出勾选。不给 = 手机上看不到任何批量入口 */
  批量?: (选中: string[], 清空: () => void, 选中行: T[]) => ReactNode;
};

export const 列键 = <T,>(c: 列定义<T>) => String(c.key ?? c.dataIndex);

/**
 * 一行叫什么名字。列表页的行各有各的形状，但「这条记录叫什么」总在这几个字段里的一个。
 * 找不到就不登记这一行——上下文里放一个 id 没有意义。
 */
export function 行名(r: object): string | null {
  const o = r as Record<string, unknown>;
  for (const k of ["name", "title", "subject", "customerName"]) if (typeof o[k] === "string" && o[k]) return o[k] as string;
  return null;
}

export default function DataListCards<T extends { id: string }>({ 行, 卡: 手机卡, 列, 行链接, 行点击, 展开, 亮, 去, 勾选 }: {
  行: T[];
  卡: 手机卡<T>;
  列: 列定义<T>[];
  行链接?: (r: T) => string;
  行点击?: (r: T) => void;
  展开?: TableProps<T>["expandable"];
  /** 要亮一下的行 */
  亮: string[];
  去: (id: string, 链: string) => void;
  /** 给了 = 勾选态 */
  勾选?: { 选中: string[]; 不可勾?: (r: T) => boolean; 切: (id: string) => void };
}) {
  return (
    <ul className="dl-cards" data-testid="dl-cards">
      {行.map((r) => {
        const 格 = (g: 卡格<T> | undefined, i: number): ReactNode | undefined => {
          if (g === undefined) return undefined;
          if (typeof g === "function") return g(r);
          const c = 列.find((x) => 列键(x) === g);
          if (!c?.render) return undefined;
          const dk = Array.isArray(c.dataIndex) ? c.dataIndex.join(".") : c.dataIndex;
          const v = c.render(dk === undefined ? undefined : (r as Record<string, unknown>)[String(dk)], r, i);
          // antd 的 render 可返回 { children, props }（合并格）：卡片只要里面的内容
          return v !== null && typeof v === "object" && !isValidElement(v) && "children" in v ? (v as { children: ReactNode }).children : (v as ReactNode);
        };
        const 值 = (g: 卡格<T> | undefined) => { const v = 格(g, 0); return v === null || v === undefined || v === "" ? <span className="muted">—</span> : v; };
        const 链 = 行链接?.(r);
        const 能点 = !(链 === "" && !行点击) && !!(行链接 || 行点击);
        const 展开格 = 展开?.expandedRowKeys?.includes(r.id) ? 展开.expandedRowRender?.(r, 0, 0, true) : null;
        const 勾中 = !!勾选?.选中.includes(r.id);
        const 禁 = !!勾选?.不可勾?.(r);
        const 内容 = (
          <>
            <div className="dl-card-top">
              <span className="dl-card-name">{值(手机卡.名)}</span>
              {手机卡.节点 !== undefined && <span className="dl-card-node">{格(手机卡.节点, 0) ?? null}</span>}
              {!勾选 && 手机卡.操作 !== undefined && 格(手机卡.操作, 0) != null && <span className="dl-card-act">{格(手机卡.操作, 0)}</span>}
            </div>
            <div className="dl-card-meta">
              {手机卡.负责人 !== undefined && <span className="dl-card-owner"><i>负责人</i>{值(手机卡.负责人)}</span>}
              {手机卡.跟进 !== undefined && <span className="dl-card-follow"><i>最近跟进</i>{值(手机卡.跟进)}</span>}
            </div>
            {展开格 && <div className="dl-card-sub">{展开格}</div>}
          </>
        );
        /* 勾选态：整张卡就是一个勾选框，里面的链接、按钮一律不可点（inert），点哪儿都是勾 / 取消 */
        if (勾选) return (
          <li key={r.id} data-row-key={r.id} className={["dl-card", 禁 ? "" : "dl-card-click", 勾中 ? "dl-card-on" : ""].filter(Boolean).join(" ")}
            role="checkbox" aria-checked={勾中} aria-disabled={禁 || undefined} aria-label={行名(r) ? `选中 ${行名(r)}` : "选中这一行"} tabIndex={禁 ? -1 : 0}
            onClick={() => { if (!禁) 勾选.切(r.id); }}
            onKeyDown={(e) => {
              if (禁 || (e.key !== " " && e.key !== "Enter")) return;
              e.preventDefault();
              勾选.切(r.id);
            }}>
            <div className="dl-card-pick" inert>
              <Checkbox checked={勾中} disabled={禁} />
              <div className="dl-card-body">{内容}</div>
            </div>
          </li>
        );
        return (
          <li key={r.id} data-row-key={r.id} className={["dl-card", 能点 ? "dl-card-click" : "", 亮.includes(r.id) ? "row-fresh" : ""].filter(Boolean).join(" ")}
            role={能点 ? "link" : undefined} tabIndex={能点 ? 0 : undefined}
            onKeyDown={能点 ? (e) => {
              if (e.key !== "Enter" || e.target !== e.currentTarget) return;
              if (链) 去(r.id, 链); else 行点击?.(r);
            } : undefined}
            onClick={能点 ? (e) => {
              if ((e.target as HTMLElement).closest("a, button, .ant-checkbox-wrapper, .ant-select, .ant-dropdown-trigger")) return;
              if (!e.currentTarget.contains(e.target as Node)) return;
              if (链) 去(r.id, 链); else 行点击?.(r);
            } : undefined}>
            {内容}
          </li>
        );
      })}
    </ul>
  );
}
