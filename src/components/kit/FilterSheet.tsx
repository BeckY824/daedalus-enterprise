"use client";
/** 手机筛选底部面板（UI-1226 丑四）：一颗「筛选（N）」钮，点开从底下升起。列表页的筛选项经 useCustomFilters 的 手机钮 进这里，别处不另写 */
import { useState, type ReactNode } from "react";
import { Button, Drawer } from "antd";
import { FilterOutlined } from "@ant-design/icons";

export default function FilterSheet({ 个数, children }: { 个数: number; children: ReactNode }) {
  const [开着, 设开着] = useState(false);
  return (
    <>
      <Button className="filter-sheet-btn" icon={<FilterOutlined />} autoInsertSpace={false} aria-label={个数 ? `筛选，已选 ${个数} 项` : "筛选"} aria-haspopup="dialog" onClick={() => 设开着(true)}>
        {个数 ? `筛选（${个数}）` : "筛选"}
      </Button>
      <Drawer title="筛选" placement="bottom" open={开着} onClose={() => 设开着(false)} rootClassName="filter-sheet" size="auto">
        <div className="filter-sheet-body">{children}</div>
      </Drawer>
    </>
  );
}
