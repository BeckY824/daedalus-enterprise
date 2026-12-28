/** 认领评级章和小卡（T-1176）：读屏名、分数、各项、封顶不写分、先核对、「只作参考」；没评级什么都不画 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PoolRatingChip, { 评级卡, type 评级展示 } from "@/components/PoolRatingChip";

const 评级: 评级展示 = { 级: "B", 分: 52, 依据: [{ 项: "能联系上", 分: 0, 话: "没有联系方式" }, { 项: "封顶", 分: 0, 话: "最高给到 B" }], 先核对: true };
const 字 = (h: string) => h.replace(/<[^>]*>/g, "");

describe("认领评级章", () => {
  it("小标写「认领 B」、读作「认领评级 B」，不用客户级别章", () => {
    const h = renderToStaticMarkup(createElement(PoolRatingChip, { 评级 }));
    expect(h).toContain('aria-label="认领评级 B"');
    expect(字(h).replace(/\s+/g, " ")).toContain("认领 B");
    expect(h).not.toContain("cust-level");
  });
  it("列表里小标后面带一句理由，悬停看全文走全站截断提示（不挂原生 title）；详情页头不带（那一行不换行，会挤没「领取」）", () => {
    const 有 = { ...评级, 理由: "没有联系方式" };
    expect(字(renderToStaticMarkup(createElement(PoolRatingChip, { 评级: 有 })))).toBe("认领 B");
    const h = renderToStaticMarkup(createElement(PoolRatingChip, { 评级: 有, 带理由: true }));
    expect(h).not.toContain("title=");
    expect(字(h)).toContain("没有联系方式");
  });
  it("没有评级不画任何东西", () => {
    expect(renderToStaticMarkup(createElement(PoolRatingChip, {}))).toBe("");
  });
  it("小卡写分、各项、封顶原因、先核对、只作参考", () => {
    const t = 字(renderToStaticMarkup(createElement(评级卡, { 评级 })));
    for (const s of ["52 分", "能联系上 0 分：没有联系方式", "封顶：最高给到 B", "先核对", "只作参考"]) expect(t).toContain(s);
    expect(t).not.toContain("封顶 0 分");
    expect(字(renderToStaticMarkup(createElement(评级卡, { 评级: { ...评级, 理由: "没有联系方式" } }))).startsWith("没有联系方式52 分")).toBe(true);
  });
});
