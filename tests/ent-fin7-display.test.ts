/** 合并版小修四：财务页只改显示的几处。数据全是编的 */
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/invoicing", useSearchParams: () => new URLSearchParams() }));

import Todo from "@/packs/finance/ui/invoicing/board/Todo";
import Overview from "@/packs/finance/ui/invoicing/board/Overview";
import type { 财务总览数据 } from "@/packs/finance/lib/board/board-sum";
import type { 财务待办数据 } from "@/packs/finance/lib/board/board-todo";

const 变更 = (id: string, 种类: string, 金额: number) => ({
  id, projectId: id, 客户: "编造客户", 项目: `编造项目${id}`, 链: "#", 金额, 币种: "CNY", 原金额: 880000, 原币种: "CNY", 提人: "销售甲", 天: 0, 看到的: "待审" as never, 能办: true, 自己提: false, 种类,
});
const 画待办 = (合同: ReturnType<typeof 变更>[]) => renderToStaticMarkup(createElement(Todo, { 数据: { 放行: [], 底价: [], 到账: [], 退款: [], 合同, 开票: [], 取消: [], 退货: [], 结算: [], 追款人们: [] } as 财务待办数据 }));
const 钱格 = (html: string) => [...html.matchAll(/<span class="ftd-money">(.*?)<\/span>/g)].map((m) => m[1].replace(/\s/g, ""));

describe("待办列表的补充协议", () => {
  it("另加一份写＋、减写－，真改总价的照旧写 原 → 新", () => {
    const 格 = 钱格(画待办([变更("a", "补充协议", 920000), 变更("b", "补充协议", -20000), 变更("c", "改价", 920000)]));
    expect(格).toEqual(["＋¥920,000", "－¥20,000", "¥880,000→¥920,000"]);
  });
});

describe("总览启用后栏的余额说明", () => {
  const 三 = { 应收: 100, 已收: 30, 余额: 20 };
  const 画 = (平台待结算: { 币种: string; 金额: number }[]) => renderToStaticMarkup(createElement(Overview, { 数据: {
    启用后: 三, 历史未核: 三, 尾款未收: 0, 质保金未收: 0, 预收: 0, 汇率差: 0, 平台待结算, 原币: [], 缺汇率单数: 0, 没填单数: 0, 算不出单数: 0, 客户: [{ id: "c", 名: "编造客户", ...三, 平台订单: [], 平台取消: false, 没算进: 0, 单: [] }],
  } as 财务总览数据 }));
  it("有平台待结算才写，只写在启用后栏", () => {
    const html = 画([{ 币种: "CNY", 金额: 50 }]);
    expect(html.split("余额不含平台待结算")).toHaveLength(2);
    expect(html.indexOf("余额不含平台待结算")).toBeLessThan(html.indexOf('aria-label="历史未核"'));
  });
  it("没有就不写", () => {
    expect(画([])).not.toContain("余额不含");
  });
});
