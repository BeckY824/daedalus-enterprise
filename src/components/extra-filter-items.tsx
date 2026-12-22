"use client";

import type { CSSProperties } from "react";
import { InputNumber, Space } from "antd";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import FilterSelect from "@/components/FilterSelect";
import type { 筛选项 } from "@/components/CustomFilters";
import { dayjs } from "@/lib/utils";
import { 改额外筛选, 解析额外筛选, type 额外条目, type 额外值 } from "@/lib/extra-filters";

/**
 * 「更多筛选」里按字段类型筛的那批（E-1095 第 3 条）：每个条目变成一个收着的筛选项，进现有的弹层，不另摆。
 * 只是把条目换成现成控件：多选 = FilterSelect(mode=multiple)，日期 = BusinessDatePicker 区间，数字 = 两格数字，有 / 无 = FilterSelect。
 * 条目名单由页面按「这个人看得到什么」给，这里不再判权限。
 */
export function 额外筛选项们<W>(条目们: readonly 额外条目<W>[], xf: string, 改: (xf: string) => void): 筛选项[] {
  const 值们 = 解析额外筛选(xf, 条目们);
  const 设 = (键: string, v: 额外值 | null) => 改(改额外筛选(xf, 条目们, 键, v));
  return 条目们.map((条) => {
    const 现 = 值们.get(条.键);
    return {
      键: `xf-${条.键}`, 名: 条.名, 宽: 条.类型 === "date" || 条.类型 === "num" ? 240 : 160, 默认外露: false, 有值: !!现,
      渲染: (style: CSSProperties) => {
        if (条.类型 === "multi") {
          return (
            <FilterSelect mode="multiple" allowClear showSearch={false} style={style} placeholder={条.名} aria-label={条.名} maxTagCount="responsive"
              value={现?.类型 === "multi" ? 现.值 : []} options={条.选项 as { value: string; label: string }[]}
              onChange={(v: string[]) => 设(条.键, v.length ? { 类型: "multi", 值: v } : null)} />
          );
        }
        if (条.类型 === "has") {
          return (
            // 选项只写「有 / 无」：勾到外面后标签是「名 · 值」（CustomFilters 外露项加前缀），再带名字会写成「邮箱 · 邮箱：有」
            <FilterSelect allowClear style={style} placeholder={条.名} aria-label={条.名}
              prefix={现 ? `${条.名} · ` : undefined}
              value={现?.类型 === "has" ? (现.有 ? "1" : "0") : undefined}
              options={[{ value: "1", label: "有" }, { value: "0", label: "无" }]}
              onChange={(v?: string) => 设(条.键, v === "1" ? { 类型: "has", 有: true } : v === "0" ? { 类型: "has", 有: false } : null)} />
          );
        }
        if (条.类型 === "date") {
          const 起 = 现?.类型 === "date" ? 现.起 : "", 止 = 现?.类型 === "date" ? 现.止 : "";
          return (
            <BusinessDatePicker.RangePicker style={style} aria-label={条.名} placeholder={[`${条.名}起`, `${条.名}止`]} format="YYYY-MM-DD" allowEmpty={[true, true]}
              value={[起 ? dayjs(起) : null, 止 ? dayjs(止) : null]}
              onChange={(v) => {
                const [a, b] = v ?? [];
                设(条.键, a || b ? { 类型: "date", 起: a ? a.format("YYYY-MM-DD") : "", 止: b ? b.format("YYYY-MM-DD") : "" } : null);
              }} />
          );
        }
        const 小 = 现?.类型 === "num" ? 现.小 : undefined, 大 = 现?.类型 === "num" ? 现.大 : undefined;
        const 写 = (a: number | null | undefined, b: number | null | undefined) =>
          设(条.键, a == null && b == null ? null : { 类型: "num", 小: a ?? undefined, 大: b ?? undefined });
        return (
          <Space.Compact style={style} className="cf-num-pair">
            <InputNumber placeholder={`${条.名}最小`} aria-label={`${条.名}最小`} value={小} onChange={(v) => 写(v as number | null, 大)} />
            <InputNumber placeholder={`${条.名}最大`} aria-label={`${条.名}最大`} value={大} onChange={(v) => 写(小, v as number | null)} />
          </Space.Compact>
        );
      },
    };
  });
}
