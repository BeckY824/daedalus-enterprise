/**
 * 市场判定（E-951）渠道页：「MQL 合格率（市场判定）」和「SQL 有效率（销售验证）」两个口径各算各的。
 * 钉：起算前的不计、未判不进分母、无判定 = null（界面「—」）、开关关着列不出现且叫法不变、合格率不影响低效预警（预警仍按销售验证的有效率）。
 * 时钟一律固定毫秒常量，期望值跟着输入算，不写日历日期。
 */
import { describe, expect, it, vi } from "vitest";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace() {}, push() {}, refresh() {} }), usePathname: () => "/channels", useSearchParams: () => new URLSearchParams() }));

// 说明和市场判定收进 ⓘ（antd Tooltip，静态渲染不出浮层）：这里把浮层内容摆在原地一起断言
vi.mock("antd", async (原) => ({ ...(await 原<typeof import("antd")>()), Tooltip: ({ title, children }: { title?: ReactNode; children?: ReactNode }) => createElement(Fragment, null, children, title) }));

import ChannelDash from "@/packs/channels/ui/ChannelDash";
import { 算看板底数, 算看板, type 看板项目, type 看板渠道 } from "@/packs/channels/lib/channel-dash";
import { 起算后的判定 } from "@/lib/enterprise/market-judge-core";

const H = 3_600_000;
const 今 = new Date(2_000_000_000_000);
const 起 = new Date(1_900_000_000_000);
const 渠道: 看板渠道 = { id: "c1", name: "渠道甲", attr: null, channelOwnerName: "—" };
const 项 = (o: Partial<看板项目>): 看板项目 => ({ channelId: "c1", phase: "线索", result: null, amount: 0, currency: "CNY", createdAt: new Date(今.getTime() - H), 判定: null, 节点们: [], ...o });
/** 起算后判定行 → 项目的市场判（模拟读库那头按起算过滤） */
const 带判 = (行: { id: string; 判: "合格" | "不合格"; at: Date }[]) => {
  const m = 起算后的判定(行.map((r) => ({ projectId: r.id, verdict: r.判, at: r.at })), 起);
  return (id: string) => m.get(id) ?? null;
};
const 看 = (项们: 看板项目[], 开: boolean) => 算看板([渠道], 算看板底数(["c1"], 项们, [], 今, null, 开)["全部"], false);

// P-渠道-26
describe("渠道页 MQL 合格率（市场判定）", () => {
  it("合格 ÷ 判过，未判不进分母；和销售验证有效率互不影响", () => {
    const 判 = 带判([
      { id: "a", 判: "合格", at: new Date(起.getTime() + H) },
      { id: "b", 判: "合格", at: new Date(起.getTime() + 2 * H) },
      { id: "c", 判: "不合格", at: new Date(起.getTime() + 3 * H) },
    ]);
    const 项们 = ["a", "b", "c", "d"].map((id) => 项({ 市场判: 判(id), 判定: id === "d" ? "有效线索" : "无效线索" }));
    const k = 看(项们, true);
    expect(k.市场判过).toBe(3);
    expect(k.市场合格).toBe(2);
    expect(k.市场合格率).toBeCloseTo(2 / 3);
    // d 没市场判：不进分母；销售验证有效率照自己的口径：4 条判定里 1 条有效
    expect(k.有效率).toBeCloseTo(1 / 4);
  });
  it("起算之前的判定不计；一条都没判 = null（界面「—」）", () => {
    const 判 = 带判([{ id: "a", 判: "合格", at: new Date(起.getTime() - H) }]);
    const k = 看([项({ 市场判: 判("a") })], true);
    expect(k.市场判过).toBe(0);
    expect(k.市场合格率).toBeNull();
  });
  it("开关关着：底数不带 市场判定开，库那头不给 市场判，合格率没数据", () => {
    const 底 = 算看板底数(["c1"], [项({})], [], 今, null, false);
    expect(底.市场判定开).toBeUndefined();
    expect(看([项({})], false).市场合格率).toBeNull();
  });
});

describe("渠道页文案（开关开 / 关）", () => {
  const 渲 = (开: boolean, 项们: 看板项目[]) => renderToStaticMarkup(createElement(ChannelDash, {
    渠道们: [渠道], 底数: 算看板底数(["c1"], 项们, [], 今, null, 开), 期: "全部", 筛了负责人: false, 能录: false, 看详情: () => {},
  }));
  it("开关关着：保持原来的「MQL 有效线索 / MQL 有效率」，没有合格率列", () => {
    const h = 渲(false, [项({ 判定: "有效线索" })]);
    expect(h).toContain("MQL 有效线索");
    expect(h).toContain("MQL 有效率");
    expect(h).not.toContain("MQL 合格率（市场判定）");
    expect(h).not.toContain("SQL 有效率");
    // 漏斗底部那一行关着不变
    expect(h).toMatch(/MQL 有效 (<!-- -->)?1 \/ 已判定/);
  });
  it("开关开着：有效率改叫 SQL 有效率（销售验证），多一列 MQL 合格率（市场判定）；没判过显示「—」", () => {
    const 空 = 渲(true, [项({ 判定: "有效线索" })]);
    expect(空).toContain("SQL 有效线索"); // UI-1226 丑二：数字条用短名，「销售验证口径」在 ⓘ（用户 12-25 一轮审看＋总控看图）
    expect(空).not.toContain("SQL 有效线索（销售验证）");
    expect(空).toContain("SQL 有效率（销售验证）");
    expect(空).not.toContain("MQL 有效率");
    // 漏斗底部那一行同 KPI 卡：开着叫 SQL，不再把销售验证的数叫 MQL（E-951 / T-0241）
    expect(空).toMatch(/SQL 有效 (<!-- -->)?1 \/ 已判定/);
    expect(空).not.toMatch(/MQL 有效 /);
    expect(空).toMatch(/MQL 合格率（市场判定）(<!-- -->)?—/);
    const 有 = 渲(true, [项({ 市场判: "合格" }), 项({ 市场判: "不合格" })]);
    expect(有).toMatch(/MQL 合格率（市场判定）(<!-- -->)?50\.0%|MQL 合格率（市场判定）(<!-- -->)?50%/);
  });
});
