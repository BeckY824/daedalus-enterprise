"use client";

import { useRef } from "react";
import { Pagination, Tag } from "antd";
import { BoardSlider, useBoardScrollKeep } from "@/components/BoardScroll";
import LevelLetter from "@/components/LevelLetter";
import { 客户看板分列 } from "@/lib/enterprise/cust-attr";
import { 有值, 空显 } from "@/lib/empty-value";
import type { CustomerRow } from "./CustomerForm";
import { 搜索时显示的列 } from "@/lib/project-core/board-search";
import EmptyState from "@/components/EmptyState";
import { 客户抬头, type 抬头节点格 } from "@/lib/enterprise/customer-title";

/**
 * 客户看板（U-客户-06）：一列一个客户属性（lib/enterprise/cust-attr.ts 客户看板分列），没填的（含导入占位的 "-"）进「—」那一列、没人时不摆（11-01）。
 * 列多（10 项起），沿用项目看板的 .pipe：列宽固定（一屏约 4 列），放不下在看板框里左右滑；0 位客户的属性列照常摆、写空态（11-01）。
 * 卡片：客户名（整段显示，同项目看板 10-30）、级别字母、客户状态、负责人；客户状态、负责人没填写「—」（lib/empty-value.ts）
 */
export default function CustomerBoard({ 行们, 字典, 加载中, 页, 每页, 总数, 翻页, 去, 去的, 抬头节点, 搜索词 = "" }: {
  行们: CustomerRow[];
  字典: { name: string; active: boolean }[];
  加载中: boolean;
  页: number;
  每页: number;
  总数: number;
  翻页: (页: number, 每页: number) => void;
  去: (id: string) => void;
  /** 点了、新页还没到的那张卡：先高亮（.is-going，跳转优化 PR-A） */
  去的?: string | null;
  /** 抬头里的当前节点（同列表第一列，CustomersView 的 抬头节点）：只有简称、全称、类型都空的客户才有 */
  抬头节点?: Record<string, 抬头节点格>;
  /** 已生效的搜索词（地址栏 keyword，不是还没提交的输入）：有词时只画有客户的列（12-16，同项目看板） */
  搜索词?: string;
}) {
  const 全部列 = 客户看板分列(行们, (r) => r.customerAttr, 字典);
  // 列里只有本页的客户（看板分页），本页没有的列不画；总数用 总数（全部页），不是本页数
  const 列们 = 搜索时显示的列(全部列.map((c) => ({ ...c, 数: c.行们.length })), 搜索词);
  const 搜着 = !!搜索词.trim();
  const 分页 = 总数 > 每页;
  const 无结果 = 搜着 && 总数 === 0;
  const 框 = useRef<HTMLDivElement>(null);
  useBoardScrollKeep(框, !无结果);
  if (无结果) {
    return (
      <div className="pipe-wrap cust-board" aria-busy={加载中}>
        <div className="pipe-none" data-testid="pipe-search-none">
          <EmptyState demo={false} title={`没有搜到「${搜索词.trim()}」`} hint="换个词试试" />
        </div>
      </div>
    );
  }
  return (
    <div className="pipe-wrap cust-board" aria-busy={加载中}>
      {搜着 && <div className="pipe-found" role="status">搜到 {总数} 位客户{分页 ? `（以下分列的是本页的 ${行们.length} 位）` : ""}</div>}
      <BoardSlider 框={框} 列们={行们} />
      <div className="pipe" ref={框}>
        {列们.map((c) => {
          return (
            <div key={c.key ?? "\u0000未设置"} className="pipe-col" aria-label={`${c.key === null ? "没填客户属性" : c.名}${c.停用 ? "（已停用）" : ""}，${c.行们.length} 位客户`}>
              <div className="pipe-h">
                <b className="clamp-1" title={c.名}>{c.名}</b>
                <span className="pipe-n">{c.行们.length}</span>
                {c.停用 && <Tag style={{ marginInlineEnd: 0 }}>停用</Tag>}
              </div>
              <div className="pipe-bar" style={{ background: c.key === null ? "var(--field-line)" : "var(--brand)" }} />
              {c.行们.length === 0 && <div className="pipe-empty">这一类还没有客户</div>}
              {c.行们.map((r) => (
                <div key={r.id} className={去的 === r.id ? "pipe-card is-going" : "pipe-card"} tabIndex={0} role="link" title={客户抬头(r, 抬头节点?.[r.id])} aria-label={`${客户抬头(r, 抬头节点?.[r.id])}，${空显(r.salesOwnerName)}`}
                  onClick={() => 去(r.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      去(r.id);
                    }
                  }}
                >
                  {/* 客户名称选填（11-19）：和列表第一列同一个抬头算法，没全称也不空 */}
                  <div className="pipe-card-t fulltext">{客户抬头(r, 抬头节点?.[r.id])}</div>
                  <div className="pipe-card-m">
                    <span className="pipe-card-o cust-board-meta">
                      <LevelLetter level={r.extra?.level} 空={null} />
                      {有值(r.custStatus) ? <span className="clamp-1" title={r.custStatus}>{r.custStatus}</span> : <span className="muted">{空显(null)}</span>}
                    </span>
                    <span className="pipe-card-o clamp-1" title={r.salesOwnerName}>{r.pool ? "公海" : 空显(r.salesOwnerName)}</span>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {总数 > 每页 && (
        <div className="cust-board-page">
          <Pagination size="small" current={页} pageSize={每页} total={总数} showSizeChanger={false} onChange={(p) => 翻页(p, 每页)}
            showTotal={(t) => `共 ${t} 位，看板分的是这一页的 ${行们.length} 位`} />
        </div>
      )}
    </div>
  );
}
