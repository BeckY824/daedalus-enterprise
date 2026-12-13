"use client";

import { Tag } from "antd";
import { PageHead } from "@/components/ui";
import DataList, { type 列 } from "@/components/DataList";
import type { 冷项目表行 } from "@/lib/enterprise/cold-choice-list";

/** 能不能选一格：负责人本人「可以选」（用满 3 次的写「只能结束 / 放回」），别人（上级）「只读」 */
const 能选字 = (r: 冷项目表行) => (!r.能选 ? "只读" : r.能继续跟 ? "可以选" : "只能结束 / 放回");

const 列们: 列<冷项目表行>[] = [
  { title: "项目", key: "项目", dataIndex: "项目", width: 220, 常驻: true },
  { title: "客户", key: "客户", dataIndex: "客户", width: 200, render: (v: string) => v || "—" },
  { title: "负责人", key: "负责人", dataIndex: "负责人", width: 120, render: (v: string) => v || "—" },
  { title: "多少天没动静", key: "天", dataIndex: "天", width: 130, render: (v: number) => `${v} 天` },
  { title: "能不能选", key: "能选", width: 150, render: (_: unknown, r) => <Tag color={r.能选 ? "gold" : undefined}>{能选字(r)}</Tag> },
];

/** 冷项目列表：全站统一的表格实现（DataList），点一行去项目页，卡在项目页里选 */
export default function ColdListView({ 行们 }: { 行们: 冷项目表行[] }) {
  return (
    <>
      <PageHead title="冷项目" subtitle="已冷到要选的项目：结束、放回公海，或继续跟" />
      <DataList<冷项目表行>
        页="cold-projects"
        空库={行们.length === 0}
        列={列们}
        行={行们}
        行链接={(r) => `/projects/${r.id}`}
        空态={{
          title: "现在没有要选的冷项目",
          hint: "项目很久没动静，到了天数就会出现在这里，负责人在项目页选结束、放回公海或继续跟。",
        }}
        手机卡={{ 名: "项目", 节点: (r) => <Tag color={r.能选 ? "gold" : undefined}>{能选字(r)}</Tag>, 负责人: "负责人", 跟进: (r) => `${r.天} 天没动静` }}
      />
    </>
  );
}
