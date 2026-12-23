"use client";

import { Tag } from "antd";
import { usePathname, useRouter } from "next/navigation";
import { PageHead } from "@/components/ui";
import PageBack from "@/components/PageBack";
import DataList, { type 列 } from "@/components/DataList";
import type { 冷项目表行 } from "@/lib/enterprise/cold-choice-list";

/** 能不能选一格：负责人本人「可以选」（用满 3 次的写「只能结束 / 退回」），别人（上级）「只读」；线索验证没走完的写「复核中」；还没到三选一档的写还差几天；到了却不用选 = 客户今晚夜扫（北京 00:05）进公海、项目跟着进，和客户页「今晚自动进公海」同一说法 */
export const 能选字 = (r: 冷项目表行) => (r.已停用 ? "只读，请安排交接" : r.验证中 ? "复核中" : !r.到三选一 ? (r.还差 > 0 ? `还差 ${r.还差} 天` : "今晚进公海") : !r.能选 ? "只读" : r.能继续跟 ? "可以选" : "只能结束 / 退回");

const 列们: 列<冷项目表行>[] = [
  { title: "客户名", key: "客户", dataIndex: "客户", width: 200, render: (v: string) => v || "—" },
  { title: "项目名", key: "项目", dataIndex: "项目", width: 220, 常驻: true },
  { title: "负责人", key: "负责人", dataIndex: "负责人", width: 120, render: (v: string) => v || "—" },
  { title: "冷了几天", key: "天", dataIndex: "天", width: 110, render: (v: number) => `${v} 天` },
  { title: "现在哪个节点", key: "节点", dataIndex: "节点", width: 220 },
  { title: "能不能选", key: "能选", width: 150, render: (_: unknown, r) => <Tag color={r.到三选一 && r.能选 ? "gold" : undefined}>{能选字(r)}</Tag> },
];

/** 冷项目列表：全站统一的表格实现（DataList），服务端分页（页码在地址里），点一行去项目页，到点的卡在项目页里选 */
export default function ColdListView({ 行们, 总数, 当前页, 每页 }: { 行们: 冷项目表行[]; 总数: number; 当前页: number; 每页: number }) {
  const router = useRouter();
  const 路径 = usePathname();
  return (
    <div className="wmod-page">
      <PageBack href="/projects" 文字="返回项目" testid="cold-back" />
      <PageHead title="冷项目" subtitle="全部冷项目，按冷了多少天从多到少；到了三选一的在项目页选结束、退回公海或继续跟" />
      <DataList<冷项目表行>
        页="cold-projects"
        白底
        空库={总数 === 0}
        列={列们}
        行={行们}
        行链接={(r) => `/projects/${r.id}`}
        分页={{ 当前页, 每页, 总数, 翻页: (页, 条) => router.push(`${路径}?page=${页}&size=${条}`) }}
        空态={{
          title: "现在没有冷项目",
          hint: "项目很久没动静，到了标冷天数就会出现在这里；到了三选一天数，负责人在项目页选结束、退回公海或继续跟。",
        }}
        手机卡={{ 名: "项目", 节点: (r) => <Tag color={r.到三选一 && r.能选 ? "gold" : undefined}>{能选字(r)}</Tag>, 负责人: "负责人", 跟进: (r) => `${r.天} 天没动静，${r.节点}` }}
      />
    </div>
  );
}
