// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：抽屉宽 400；「打开整页」换成底部「看全部计划」。
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * UI-1208e B1 守卫：客户页头「跟进计划」入口 + 右侧 400 抽屉 + 整页深链（读源码，不渲染）
 */
const 读 = (p: string) => readFileSync(p, "utf8");
const 客户页 = 读("src/app/(app)/customers/CustomersView.tsx");
const 抽屉 = 读("src/app/(app)/follow-ups/plans/PlansDrawer.tsx");
const 整页 = 读("src/app/(app)/follow-ups/plans/page.tsx");
const 视图 = 读("src/app/(app)/follow-ups/plans/PlansView.tsx");

describe("跟进计划入口（页头）", () => {
  it("入口不是 button 里套 a，也不用 emoji，用日历图标组件", () => {
    const i = 客户页.indexOf('key="followplans"');
    expect(i).toBeGreaterThan(0);
    const 段 = 客户页.slice(客户页.lastIndexOf("const 跟进计划钮", i), 客户页.indexOf("离职交接钮", i));
    expect(段).not.toMatch(/<Link[^>]*follow-ups\/plans/);
    expect(段).toContain("CalendarOutlined");
    expect(段).toContain("onClick");
    expect(段).not.toContain("📅");
  });
});

describe("跟进计划抽屉", () => {
  it("桌面宽 400，767 以下全宽，断点用 767（公用抽屉壳）", () => {
    const 壳 = 读("src/components/kit/SideDrawer.tsx");
    expect(抽屉).toContain("<SideDrawer");
    expect(抽屉).not.toContain("宽={");
    expect(壳).toContain("宽 = 400");
    expect(壳).toContain('useNarrow("(max-width: 767px)")');
    expect(壳).toContain('size={窄 ? "100%" : `min(${宽}px, calc(100vw - 16px))`}');
  });
  it("抽屉内容就是整页那份（嵌入模式），不另写一套业务", () => {
    expect(抽屉).toContain("<PlansView");
    expect(抽屉).toContain("嵌入");
    expect(抽屉).toContain("取抽屉计划");
  });
});

describe("深链 /follow-ups/plans", () => {
  it("整页路由仍在，且读 ?scope=mine / ?customer / ?new / ?n", () => {
    expect(整页).toContain("searchParams");
    expect(整页).toContain("<PlansView");
    const 取数 = 读("src/app/(app)/follow-ups/plans/load.ts");
    for (const k of ["sp.scope", "sp.new", "sp.customer", "sp.n"]) expect(取数).toContain(k);
  });
  it("整页有「返回客户列表」，嵌入时不要", () => {
    // 页头公用件画「← 返回××」；页头只在整页那一支，嵌入那一支没有
    const 嵌入支 = 视图.slice(视图.indexOf("{嵌入 ? ("), 视图.indexOf("<PageHead"));
    expect(嵌入支).toContain("plans-embed-bar");
    expect(嵌入支).not.toContain("返回");
    expect(视图).toContain('返回={<PageBack href="/customers" 文字="返回客户列表" testid="back-to-list" />}');
  });
  it("底部「看全部计划」指向 /follow-ups/plans?scope=mine", () => {
    expect(抽屉).toContain("/follow-ups/plans?scope=mine");
    expect(抽屉).toContain("看全部计划");
  });
});
