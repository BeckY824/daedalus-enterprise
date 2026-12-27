"use client";

import { Grid, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import DataListCards, { 全列手机卡 } from "@/components/DataListCards";
import type { 列 } from "@/components/DataList";

type 卡行 = Record<string, unknown> & { id: string };

/** 这一页的小表：电脑宽照旧固定列宽的表格；手机（<768）一行一张卡，同列表页的手机卡片，每一列都在 */
export default function CardTable<T extends object>({ rowKey, 列: 列们, 行, 名, x, className }: { rowKey: keyof T & string; 列: ColumnsType<T>; 行: T[]; 名: string; x: number; className?: string }) {
  if (Grid.useBreakpoint().md !== false) {
    return <Table<T> rowKey={rowKey} size="small" className={className} columns={列们} dataSource={行} pagination={false} tableLayout="fixed" scroll={{ x }} />;
  }
  const 卡列 = 列们 as unknown as 列<卡行>[]; // 泛型行类型进不了共用卡片的列定义，渲染时照样把原行传给各列
  return (
    <div className="at-cards">
      <DataListCards<卡行> 行={行.map((r) => ({ ...r, id: String(r[rowKey]) }))} 卡={全列手机卡(卡列, { 名 })} 列={卡列} 亮={[]} 去={() => {}} />
    </div>
  );
}
