"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Select, Table } from "antd";
import { SchemeAct, SchemeBar, SchemeChip, type SchemeKind } from "@/components/SchemeC";
import { 周数选项, 默认周数, 状态们, type 使用状态, type 功能使用结果, type 功能使用行 } from "@/lib/enterprise/use-count-weeks";
import type { 查功能使用 } from "./feature-usage-actions";

/**
 * 设置 → 功能使用情况（T-0741）：一个功能一行，最近几周每周几个人、几次，没人用的排前面。
 * 只给系统管理员（SettingsBody 判、动作里再判）。只到功能这一层：不写是谁用的，行点不动。
 * 换周数时旧表留着，新数到了再换；窄屏表格在框里横滚，功能名钉在左边。
 */
const 色: Record<使用状态, SchemeKind> = { 没人用: "warn", 没打开: "idle", 在用: "ok" };
const 状态选项 = [{ value: "", label: "全部状态" }, ...状态们.map((s) => ({ value: s, label: s }))];
const 周选项 = 周数选项.map((n) => ({ value: n, label: `最近 ${n} 周` }));
const 读不到话 = "功能使用情况暂时读不到，请稍后再试";

export default function FeatureUsageTab({ 查 }: { 查: typeof 查功能使用 }) {
  const [周数, set周数] = useState<number>(默认周数);
  const [状态, set状态] = useState("");
  const [数据, set数据] = useState<功能使用结果 | null>(null);
  const [错, set错] = useState("");
  const [读着, set读着] = useState(true);
  const 请求号 = useRef(0); // 只认最后一次发出的
  const 拉 = useCallback((n: number) => {
    const 号 = ++请求号.current;
    查(n).catch(() => ({ ok: false as const, error: 读不到话 })).then((r) => {
      if (号 !== 请求号.current) return;
      if (r.ok && r.数据) { set数据(r.数据); set错(""); }
      else set错(r.ok ? 读不到话 : r.error);
      set读着(false);
    });
  }, [查]);
  useEffect(() => { 拉(默认周数); return () => { 请求号.current++; }; }, [拉]);
  const 重拉 = (n: number) => { set读着(true); 拉(n); };

  const 行们 = (数据?.行们 ?? []).filter((x) => !状态 || x.状态 === 状态);
  const 列 = [
    { title: "功能", dataIndex: "名", key: "名", width: 140, fixed: "left" as const, render: (v: string) => <span className="ml-cell">{v}</span> },
    { title: "状态", dataIndex: "状态", key: "状态", width: 92, render: (v: 使用状态) => <SchemeChip kind={色[v]}>{v}</SchemeChip> },
    ...(数据?.周们 ?? []).map((周, i) => ({
      title: i === 0 ? "本周" : `${周.slice(5)} 起`, key: 周, width: 112, align: "right" as const,
      render: (_: unknown, r: 功能使用行) => <span className={r.周[i].次 || r.周[i].人 ? "fu-num" : "fu-num fu-zero"}>{r.周[i].人} 人 · {r.周[i].次} 次</span>,
    })),
  ];
  return (
    <div data-testid="feature-usage">
      <p className="fu-note">每周从周一算，按北京时间。数字最多晚 10 分钟；只统计到功能，不显示是谁用的。突然集中操作的日子（比如批量导入）没有剔除，那一周次数会偏高。</p>
      <div className="ml-bar">
        <Select data-set-id="feature-usage.weeks" aria-label="看几周" className="ml-type" value={周数} options={周选项} onChange={(n: number) => { set周数(n); 重拉(n); }} />
        <Select data-set-id="feature-usage.status" aria-label="按状态筛" className="ml-type" value={状态} options={状态选项} onChange={(v: string) => set状态(v)} />
        {数据 && !错 && <span className="ml-count" role="status">共 {行们.length} 个功能</span>}
      </div>
      {错 ? <SchemeBar kind="warn" label="读取失败" role="alert" actions={<SchemeAct onClick={() => 重拉(周数)} disabled={读着}>重试</SchemeAct>}>{错}</SchemeBar>
        : <Table<功能使用行> data-set-id="feature-usage.table" size="small" rowKey="名" loading={读着} columns={列} dataSource={行们} tableLayout="fixed" scroll={{ x: 232 + 112 * (数据?.周们.length ?? 0) }}
          pagination={{ pageSize: 50, hideOnSinglePage: true, showSizeChanger: false }} locale={{ emptyText: 数据 ? "这几周没有符合的功能" : " " }} />}
    </div>
  );
}
