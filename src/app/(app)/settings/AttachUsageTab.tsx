"use client";

import { useNarrow } from "@/lib/roster";
import { useExposeCount } from "@/components/UseCount";
import { useEffect, useState } from "react";
import { Spin, Table, Tooltip } from "antd";
import { SchemeBar } from "@/components/SchemeC";
import type { 附件占比结果 } from "@/lib/enterprise/attach-usage";
import type { 查附件占比 } from "./attach-usage-actions";

/**
 * 设置 → 附件占比（二阶段 5.2）：只读，只给系统管理员（SettingsBody 判、动作里再判）。
 * 按部门 / 人 / 文件类型看附件体积和件数。「无感 vs 手工占比」「存储额度预警」暂无数据来源，本页不显示。
 * 一行、放不下省略号，悬停看全；空值「—」。
 */
const 体积 = (b: number) => (b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(1)} KB` : b < 1024 ** 3 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024 ** 3).toFixed(2)} GB`);
const 一行 = (v: string) => <Tooltip title={v}><span className="ml-cell">{v || "—"}</span></Tooltip>;

export default function AttachUsageTab({ 查 }: { 查: typeof 查附件占比 }) {
  const [数据, set数据] = useState<附件占比结果 | null>(null);
  const [错, set错] = useState("");
  // 手机上数字列收窄，首列（部门、文件类型）才读得全
  const 窄 = useNarrow("(max-width: 767px)");
  const 盯 = useExposeCount("attach-usage-view"); // 露出约 1 秒才计（15b-4）
  useEffect(() => {
    let 废 = false;
    查().then((r) => {
      if (废) return;
      if (r.ok) set数据(r.数据);
      else set错(r.error);
    }).catch(() => !废 && set错("读取失败，请刷新重试"));
    return () => {
      废 = true;
    };
  }, [查]);
  if (错) return <SchemeBar kind="warn" label="读取失败" role="alert">{错}</SchemeBar>;
  if (!数据) return <Spin />;
  const 总 = 数据.总字节;
  const 占 = (b: number) => (总 > 0 ? `${((b / 总) * 100).toFixed(1)}%` : "—");
  const 列 = (首: string) => [
    { title: 首, dataIndex: "名", key: "名", ellipsis: true, render: (v: string) => 一行(v) },
    { title: "件数", dataIndex: "件数", key: "件数", width: 窄 ? 56 : 90, align: "right" as const },
    { title: "体积", dataIndex: "字节", key: "字节", width: 窄 ? 84 : 110, align: "right" as const, render: (v: number) => 体积(v) },
    { title: "占比", key: "占比", width: 窄 ? 72 : 80, align: "right" as const, className: "nowrap", render: (_: unknown, r: { 字节: number }) => 占(r.字节) },
  ];
  const 人列 = [{ title: "部门", dataIndex: "部门", key: "部门", width: 140, ellipsis: true, render: (v: string) => 一行(v) }, ...列("人")];
  return (
    <div ref={盯}>
      <p>附件合计 {数据.总件数} 件，{体积(数据.总字节)}。统计含已删记录上的附件。</p>
      <h4>按部门</h4>
      <Table data-set-id="attach-usage.dept" size="small" locale={{ emptyText: "还没有附件" }} rowKey="key" pagination={false} columns={列("部门")} dataSource={数据.按部门} />
      <h4>按文件类型</h4>
      <Table data-set-id="attach-usage.type" size="small" locale={{ emptyText: "还没有附件" }} rowKey="key" pagination={false} columns={列("文件类型")} dataSource={数据.按类型} />
      <h4>按人</h4>
      <Table data-set-id="attach-usage.person" size="small" locale={{ emptyText: "还没有附件" }} rowKey="key" pagination={{ pageSize: 20, hideOnSinglePage: true }} columns={人列} dataSource={数据.按人} scroll={{ x: "max-content" }} />
    </div>
  );
}
