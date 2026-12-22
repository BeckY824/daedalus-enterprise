import { Fragment, createElement, type ReactNode } from "react";
import type { SelectProps } from "antd";
import { 少选项上限 } from "@/lib/filter-search";
import { 多选上限, 写多选, 读多选 } from "@/lib/multi-value";

/** 框里的字：选一个写它的名字，选多个写「第一个 等 N 项」 */
const 框里字: SelectProps["maxTagPlaceholder"] = (们) => {
  const 头 = (们[0]?.label ?? 们[0]?.value) as ReactNode;
  return 们.length > 1 ? createElement(Fragment, null, 头, ` 等 ${们.length} 项`) : 头;
};

/**
 * 筛选下拉改成可多选（客户列表五个筛选，T-0795）：铺给 FilterSelect 的几个属性，值在地址栏的写法见 lib/multi-value.ts。
 * 选中的不逐个摆标签、收成一句，摆在外面时照旧是一枚「名 · 值 ×」标签（components/CustomFilters.tsx 外露项），手机宽也放得下。
 * 选到上限，没选的点不动。选项多于 12 个的可以打字搜，不多的纯点选（同 FilterSelect 少选项上限）
 */
export const 多选属性 = (raw: string | undefined, 改: (v: string) => void, 项数 = 0): SelectProps => ({
  mode: "multiple", value: 读多选(raw), onChange: (v?: string[]) => 改(写多选(v ?? [])),
  maxCount: 多选上限, maxTagCount: 0, maxTagPlaceholder: 框里字, className: "ms-one",
  ...(项数 > 少选项上限 ? {} : { showSearch: false }),
});
