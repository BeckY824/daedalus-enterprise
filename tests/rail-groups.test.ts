/** 左栏分组和手机菜单（12-25，components/RailGroups）：同一份顺序；组里没项时组标题不出现 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RailGroups, { 抽屉项 } from "@/components/RailGroups";
import { 企业版根目录 } from "@/lib/enterprise/nav";

const 项 = (x: ReturnType<typeof 企业版根目录>[number]) => ({ key: x.key, icon: null, label: x.label, 组: "主" as const, 区: x.区 });
const 左栏 = (nav: ReturnType<typeof 项>[]) =>
  renderToStaticMarkup(createElement(RailGroups<(typeof nav)[number]>, { nav, 一项: (n) => createElement("a", { key: n.key }, n.label), 消息: createElement("a", null, "消息") }))
    .replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean);
const 抽屉 = (nav: ReturnType<typeof 项>[], 有消息 = true) =>
  抽屉项(nav, 有消息, ({ key, icon, label }) => ({ key, icon, label })).flatMap((i) => {
    if ("children" in i) return [`[${i.label}]`, ...(i.children ?? []).map((c) => c.label)];
    if ("type" in i) return [];
    return [typeof i.label === "string" ? i.label : "消息"];
  });

// 入口资格由外壳按角色算（开票、教练台、能力矩阵、话术库）
const 角色 = [
  { 名: "销售 / 市场成员（四个入口都没有）", 开关: [false, false, false, false], 台: ["渠道"] },
  { 名: "财务（开票）", 开关: [true, false, false, false], 台: ["渠道", "开票"] },
  { 名: "销售管理（教练台、能力矩阵、话术库）", 开关: [false, true, true, true], 台: ["渠道", "教练台", "能力矩阵", "话术库"] },
  { 名: "系统管理员（全开）", 开关: [true, true, true, true], 台: ["渠道", "开票", "教练台", "能力矩阵", "话术库"] },
  { 名: "只有话术库（录音确认人）", 开关: [false, true, false, false], 台: ["渠道", "话术库"] },
] as const;

describe("左栏分组", () => {
  it.each(角色)("$名：左栏和手机菜单同一份顺序", ({ 开关, 台 }) => {
    const nav = 企业版根目录("客户", ...(开关 as readonly [boolean, boolean, boolean, boolean])).map(项);
    expect(左栏(nav)).toEqual(["首页", "消息", "客户", "公海", "复盘", "业务工作台", ...台]);
    expect(抽屉(nav)).toEqual(["首页", "消息", "客户", "公海", "复盘", "[业务工作台]", ...台, "设置"]);
  });
  it("业务工作台没有可见项时不出组标题；没有通知的部署没有「消息」", () => {
    const nav = 企业版根目录("客户").filter((x) => !x.区).map(项);
    expect(左栏(nav)).not.toContain("业务工作台");
    expect(抽屉(nav, false)).toEqual(["首页", "客户", "公海", "复盘", "设置"]);
  });
});
