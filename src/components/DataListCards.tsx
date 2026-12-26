"use client";

import { isValidElement, useState, type ReactNode } from "react";
import { Button, Checkbox, Dropdown, Tooltip } from "antd";
import { SwapOutlined, ArrowUpOutlined, ArrowDownOutlined } from "@/components/icons";
import { 列显示名 } from "@/lib/col-label";
import { InfoTip } from "./SchemeC";
import { 下一序, type 排序态 } from "@/lib/sort-cycle";
import type { TableProps } from "antd/es/table";
import type { SortOrder } from "antd/es/table/interface";
import type { 列 as 列定义 } from "./DataList";

// 手机宽（< 768）DataList 的轻卡片（P3-4）和卡片上的勾选（T-0736）。勾选状态、批量条都在 DataList 里，这里只管画和点

/** 手机宽卡片里一格从哪来：写列键（用那一列的 render，没写 render 就显示 dataIndex 的原值）或直接给函数；列键找不到的格不画，函数返回空的画「—」 */
export type 卡格<T> = string | ((r: T) => ReactNode);
/** 手机宽（< 768）名单改成一行一张轻卡片（P3-4）：名字（一行省略）+ 节点胶囊 + 负责人 + 最近跟进，点卡进详情；电脑宽照旧表格 */
export type 手机卡<T> = {
  前?: 卡格<T>; 名: 卡格<T>; 节点?: 卡格<T>; 负责人?: 卡格<T>; 跟进?: 卡格<T>; 操作?: 卡格<T>;
  /** 再往下一行一项；标 空 = 分配这类按钮：不带小字、这格没东西整行不画、勾选态不画 */
  附?: { 标: string; 格: 卡格<T>; /** 表头上那份口径说明：「展开全部」后在小字旁摆 ⓘ */ 说明?: ReactNode; /** 收在卡片底部「展开全部」后面 */ 收?: boolean; /** 这一格是「—」就整行不画（联系人：多数人只填了一两项） */ 空不画?: boolean }[];
  /** 批量条「N 位已选」里的量词，不写 = 位 */
  单位?: string;
  /** 「负责人」那一格放的不是负责人（我待跟的：原定那句），不带「负责人」小字 */
  负责人无标?: boolean;
  /** 给了（且表格有 批量）：手机宽能按「选择」进入勾选，底部条摆这里给的按钮。勾选、跨页全选和电脑宽是同一份；清空 = 清掉并退出勾选。不给 = 手机上看不到任何批量入口 */
  批量?: (选中: string[], 清空: () => void, 选中行: T[]) => ReactNode;
};

export const 列键 = <T,>(c: 列定义<T>) => String(c.key ?? c.dataIndex);

/** 表头里挂的那个 Tooltip 的话（口径说明）；没挂 = 没有 */
function 取说明(n: ReactNode): ReactNode {
  if (Array.isArray(n)) return n.map(取说明).find(Boolean);
  if (!isValidElement<{ title?: ReactNode; children?: ReactNode }>(n)) return undefined;
  return n.type === Tooltip ? n.props.title : 取说明(n.props.children);
}

/**
 * 表格的每一列都上卡片（联系人、开票、渠道、重复客户处理）：名 / 节点 / 操作摆第一行，其余按列序一项一行、小字写列名；
 * 键是 act / op 的操作列不带小字，排最后。hidden 的列照样不画。以后加列，手机上自动跟着有。
 * 收默认藏（渠道，字段太多）：电脑默认收着的列（默认: false）收在「展开全部」后面，操作列照旧在外面
 */
export function 全列手机卡<T>(列: 列定义<T>[], { 收默认藏, 空不画, ...头 }: Pick<手机卡<T>, "名" | "节点" | "操作" | "单位"> & { 收默认藏?: boolean; 空不画?: boolean }, 已摆: string[] = []): 手机卡<T> {
  const 摆了 = [头.名, 头.节点, 头.操作, ...已摆].filter((x): x is string => typeof x === "string");
  const 是操作 = (k: string) => k === "act" || k === "op";
  const 余 = 列.filter((c) => !c.hidden && !摆了.includes(列键(c)));
  return {
    ...头,
    附: [...余.filter((c) => !是操作(列键(c))), ...余.filter((c) => 是操作(列键(c)))].map((c) => ({ 标: 是操作(列键(c)) ? "" : 列显示名(c), 格: 列键(c), 空不画, 收: 收默认藏 && c.默认 === false && !是操作(列键(c)), 说明: 收默认藏 ? 取说明(c.title as ReactNode) : undefined })),
  };
}

/** 这一格画出来就是个「—」（字，或只包着它的一层标签） */
const 是空显 = (v: ReactNode) => (isValidElement<{ children?: ReactNode }>(v) ? v.props.children : v) === "—";

/** 按列的 dataIndex 取这一行的原值，同 antd 表格：数组是一层层往里取的路径，不是拼成一个键 */
function 取原值(r: object, 键: 列定义<object>["dataIndex"]): unknown {
  if (键 === undefined || 键 === null) return undefined;
  const 路: readonly unknown[] = Array.isArray(键) ? 键 : [键];
  return 路.reduce<unknown>((o, k) => (o === null || o === undefined ? undefined : (o as Record<string, unknown>)[String(k)]), r);
}

/**
 * 一行叫什么名字。列表页的行各有各的形状，但「这条记录叫什么」总在这几个字段里的一个。
 * 找不到就不登记这一行——上下文里放一个 id 没有意义。
 */
export function 行名(r: object): string | null {
  const o = r as Record<string, unknown>;
  for (const k of ["name", "title", "subject", "customerName"]) if (typeof o[k] === "string" && o[k]) return o[k] as string;
  return null;
}

/**
 * 卡片上方那一行：全选本页 / 排序 / 选择。卡片没有表头也没有「列」键，排序从全部列里取可排的（默认收起的列也能排；
 * 权限上不给看的列页面本来就不放进 列 里）；和表头同一份 sort 参数、同一个三态循环（lib/sort-cycle）
 */
export function DataListCardBar<T>({ 列, 排序, 勾选, 图标 = false }: {
  /** 排序钮只留图标（和搜索同一行时） */
  图标?: boolean;
  列: 列定义<T>[];
  排序?: (key: string, order: SortOrder) => void;
  勾选?: { 开: boolean; 全勾: boolean; 跨页: boolean; 能全选: boolean; 切本页: () => void; 进: () => void; 退: () => void };
}) {
  const 可排的列 = 排序 ? 列.filter((c) => c.sorter === true) : [];
  if (!勾选 && !可排的列.length) return null;
  const 亮 = 可排的列.find((c) => c.sortOrder === "ascend" || c.sortOrder === "descend");
  const 箭 = (o: unknown) => (o === "ascend" ? "↑" : o === "descend" ? "↓" : "");
  const 箭图 = (o: unknown) => (o === "ascend" ? <ArrowUpOutlined aria-hidden /> : o === "descend" ? <ArrowDownOutlined aria-hidden /> : null);
  const 名 = 亮 ? `${列显示名(亮)} ${箭(亮.sortOrder)}` : "默认";
  return (
    <div className="dl-sort-bar">
      {勾选?.开 && <Button size="small" className="dl-pick-all" disabled={!勾选.能全选} onClick={勾选.切本页}>{勾选.全勾 ? (勾选.跨页 ? "取消本页" : "取消全选") : "全选本页"}</Button>}
      {可排的列.length > 0 && (
        <Dropdown
          trigger={["click"]}
          menu={{
            items: 可排的列.map((c) => ({
              key: 列键(c),
              label: <span className="dl-sort-item">{列显示名(c)}<i aria-hidden>{箭图(c.sortOrder)}</i></span>,
            })),
            selectedKeys: 亮 ? [列键(亮)] : [],
            onClick: ({ key }) => {
              const c = 可排的列.find((x) => 列键(x) === key);
              if (c) 排序!(key, 下一序(c.sortOrder as 排序态 | undefined, c.sortDirections?.[0] === "descend" ? "descend" : "ascend"));
            },
          }}
        >
          <Button size="small" icon={<SwapOutlined rotate={90} />} className="dl-sort-btn" aria-label={`排序：${名}`}>{图标 ? null : 亮 ? <>{列显示名(亮)} {箭图(亮.sortOrder)}</> : 名}</Button>
        </Dropdown>
      )}
      {勾选 && <Button size="small" autoInsertSpace={false} onClick={勾选.开 ? 勾选.退 : 勾选.进}>{勾选.开 ? "取消" : "选择"}</Button>}
    </div>
  );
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
  const [展开的卡, set展开的卡] = useState<string[]>([]);
  return (
    <ul className="dl-cards" data-testid="dl-cards">
      {行.map((r) => {
        const 格 = (g: 卡格<T> | undefined, i: number): ReactNode | undefined => {
          if (g === undefined) return undefined;
          if (typeof g === "function") return g(r);
          const c = 列.find((x) => 列键(x) === g);
          if (!c) return undefined;
          const 原值 = 取原值(r, c.dataIndex as 列定义<object>["dataIndex"]);
          // 没写 render = 显示原值，同电脑表格（antd）；原值是对象时 antd 画空，这里当空值写「—」
          if (!c.render) return 原值 !== null && typeof 原值 === "object" && !Array.isArray(原值) && !isValidElement(原值) ? undefined : (原值 as ReactNode);
          const v = c.render(原值, r, i);
          // antd 的 render 可返回 { children, props }（合并格）：卡片只要里面的内容
          return v !== null && typeof v === "object" && !isValidElement(v) && "children" in v ? (v as { children: ReactNode }).children : (v as ReactNode);
        };
        const 值 = (g: 卡格<T> | undefined) => { const v = 格(g, 0); return v === null || v === undefined || v === "" ? <span className="muted">—</span> : v; };
        const 链 = 行链接?.(r);
        const 能点 = !(链 === "" && !行点击) && !!(行链接 || 行点击);
        const 展开格 = 展开?.expandedRowKeys?.includes(r.id) ? 展开.expandedRowRender?.(r, 0, 0, true) : null;
        const 勾中 = !!勾选?.选中.includes(r.id);
        const 禁 = !!勾选?.不可勾?.(r);
        const 附格 = (x: NonNullable<手机卡<T>["附"]>[number], i: number) => {
          if (!x.标 && 勾选) return null;
          const v = x.标 ? 值(x.格) : 格(x.格, 0);
          if (x.空不画 && x.标 && 是空显(v)) return null;
          return v === null || v === undefined || v === "" ? null : <div key={i} className="dl-card-extra">{x.标 && <i>{x.标}{展了 && x.说明 ? <InfoTip text={x.说明} label={`${x.标}说明`} /> : null}</i>}{v}</div>;
        };
        const 全部附 = 手机卡.附 ?? [];
        const 有收 = 全部附.some((x) => x.收);
        const 展了 = 展开的卡.includes(r.id);
        const 内容 = (
          <>
            <div className="dl-card-top">
              {手机卡.前 !== undefined && !勾选 && <span className="dl-card-pre">{格(手机卡.前, 0)}</span>}
              <span className="dl-card-name">{值(手机卡.名)}</span>
              {手机卡.节点 !== undefined && <span className="dl-card-node">{格(手机卡.节点, 0) ?? null}</span>}
              {!勾选 && 手机卡.操作 !== undefined && 格(手机卡.操作, 0) != null && <span className="dl-card-act">{格(手机卡.操作, 0)}</span>}
            </div>
            <div className="dl-card-meta">
              {手机卡.负责人 !== undefined && <span className={手机卡.负责人无标 ? "dl-card-owner dl-card-due" : "dl-card-owner"}>{!手机卡.负责人无标 && <i>负责人</i>}{值(手机卡.负责人)}</span>}
              {手机卡.跟进 !== undefined && <span className="dl-card-follow"><i>最近跟进</i>{值(手机卡.跟进)}</span>}
            </div>
            {全部附.map((x, i) => (x.收 ? null : 附格(x, i)))}
            {展了 && 全部附.map((x, i) => (x.收 ? 附格(x, i) : null))}
            {展开格 && <div className="dl-card-sub">{展开格}</div>}
            {有收 && !勾选 && (
              <Button type="link" className="dl-card-more" aria-expanded={展了}
                onClick={() => set展开的卡((s) => (展了 ? s.filter((id) => id !== r.id) : [...s, r.id]))}>
                {展了 ? "收起" : "展开全部"}
              </Button>
            )}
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
