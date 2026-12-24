"use client";

/**
 * 列表行高两档（T-1094）：标准 40、紧凑 34。摆在 DataList 的「列」菜单里，本人记住、全站列表同一个选择
 * （和列设置同一套偏好：UserPref 键 cols:density，随页面带下来、不多查库）。手机宽不出、行也不压（样式只在 ≥768 生效）。
 */
import { Segmented } from "antd";
import type { MenuProps } from "antd";
import { useAccountPref } from "@/lib/user-pref-client";

export function useListDensity(手机: boolean): { 类: string; 菜单项: NonNullable<MenuProps["items"]> } {
  const [存, 设] = useAccountPref("list-cols:density");
  const 紧凑 = !!存?.includes("compact");
  return {
    类: 紧凑 ? "dl-rows dl-compact" : "dl-rows",
    菜单项: 手机 ? [] : [
      { type: "divider", key: "density-sep" },
      {
        key: "density",
        label: (
          <span className="dl-density">
            行高
            <Segmented<string> size="small" aria-label="行高" value={紧凑 ? "compact" : "standard"} onChange={(v) => 设(v === "compact" ? ["compact"] : null)}
              options={[{ label: "标准", value: "standard" }, { label: "紧凑", value: "compact" }]} />
          </span>
        ),
      },
    ],
  };
}
