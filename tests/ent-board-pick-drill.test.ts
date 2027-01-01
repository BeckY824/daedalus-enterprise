import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProjectNowView, ProjectPeriodView } from "@/packs/board/ui/overview/ProjectStatsView";
import BoardTodos from "@/packs/board/ui/overview/BoardTodos";
import BoardTalks from "@/packs/board/ui/overview/BoardTalks";
import { 多位串 } from "@/lib/biz-core/board-pick";

// T-1765 钻取：选了多位时，只认一个负责人的名单页不做成链接，复盘页自己的链接带上人
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/overview",
}));

const 多位 = "ownerId=u1%2Cu2&team=u9";
const 数 = {
  外币: false, 公海: 4, 待核: { 商机: 0, 订单: 0 }, 线索转商机: 0, 漏斗: [], 线索节点: [], 节点: [], 结局: [{ result: "异常状态", count: 1 }],
  阶段: ["线索", "商机", "订单", "交付"].map((phase) => ({ phase, count: 2, amount: 100 })),
  按人: [{ id: "u1", name: "测试甲", 线索: 3, 商机: 1, 订单: 1, 待认领: 0, 商机金额: 1, 订单金额: 1 }],
};
const 概况 = {
  概况: { 在跟: 5, 待认领: 0, 逾期任务: 2, 未解决卡点: 1, 已回款: 0, 待回款: 0, 外币项目: 0, 将回公海: 3 },
  预警: [], 分布: { 总数: 1, 按主体: [], 按状态: [] },
};
const 一段 = { 外币: false, 合计: { 新建: 0, 转商机: 0, 转订单: 0, 成功交付: 0, 交付金额: 0, 线索流失: 0, 丢单: 0, 异常状态: 0 }, 按人: [], trend: [], 漏斗: [], 线索节点: [], 线索转商机: 0 };
const 页 = (el: unknown) => renderToStaticMarkup(el as never).replaceAll("&amp;", "&");
const 链们 = (s: string) => [...s.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
const 名单 = (s: string) => 链们(s).filter((x) => /^\/(projects|leads|pool)(\?|$)/.test(x));

const 现在页 = (多?: string) => 页(h(ProjectNowView, { 数, 本位币: "CNY", 单人: false, 概况, 多位: 多 } as never));
const 时段页 = (多?: string) => 页(h(ProjectPeriodView, { 数: 一段, 本位币: "CNY", 口径: "本月", 单人: false, 未填签约: 2, 多位: 多 } as never));
const 回收页 = (多?: string) => 页(h(BoardTodos, { 数: { 计数: { overdue: 0, today: 0, week: 0, all: 0 }, 总数: 0, 页: 1, 行: [] }, 卡: "all", 回收: { 开: true, 条: [{ 阶段: "线索", 节点: "潜客培育", 天数: 7, 数: 1 }], 总数: 1 }, 回收项目: [], 只看自己: false, 看全员: true, 多位: 多 } as never));
const 沟通页 = (多?: string) => 页(h(BoardTalks, { 数: { 总数: 0, 页: 1, 行: [] }, 段: "all", 方式: "", 只看自己: false, 缺: { 总数: 7, 行: [] }, 多位: 多 } as never));

describe("复盘多选的钻取", () => {
  it("多位串：单人、没选 = 没有；多位 = 只带选了的那几样", () => {
    expect(多位串(undefined, undefined)).toBeUndefined();
    expect(多位串({ 人: ["u1"], 队: [], 线: [] }, "u1")).toBeUndefined();
    expect(多位串({ 人: ["u1", "u2"], 队: ["u9"], 线: [] }, undefined)).toBe(多位);
  });

  it("没多选：链接照旧", () => {
    const 都 = 名单(现在页()).join(" ");
    for (const 串 of ["/leads?", "/projects?f=due-soon", "/pool?", "/projects?ownerId=u1"]) expect(都).toContain(串);
    expect(链们(现在页())).toContain("/overview?tab=todo&f=overdue");
    expect(名单(时段页())).toContain("/projects?f=no-sign-date");
    expect(名单(回收页())).toContain("/projects?f=due-soon");
    expect(名单(沟通页())).toContain("/projects?f=no-follow");
  });

  it("多位 · 数据页：只剩按人那一行的链接，逾期任务带上人，数字照显示", () => {
    const s = 现在页(多位);
    expect(名单(s).filter((x) => !x.includes("ownerId=u1"))).toEqual([]);
    expect(名单(s).join(" ")).toContain("ownerId=u1");
    expect(链们(s)).toContain(`/overview?tab=todo&f=overdue&${多位}`);
    expect(链们(s)).toContain("/overview?tab=block");
    expect(s).toContain("公海里还有 4 个");
    expect(s).toContain("看全部 3 个");
    expect(s).toContain("选了多位时不能点进去");
  });

  it("多位 · 时段、任务、沟通：没有去名单的链接，数字还在", () => {
    for (const [s, 字] of [[时段页(多位), "单还没填签约日期"], [回收页(多位), "去看"], [沟通页(多位), "7"]]) {
      expect(名单(s)).toEqual([]);
      expect(s).toContain(字);
      expect(s).toContain("选了多位时不能点进去");
    }
  });
});
