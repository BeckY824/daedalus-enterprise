import "./helpers/ent-off"; // 照没开企业版写的
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 提交转让后「移交申请中」条要马上出：客户页不管有没有交接，根都得是同一个 CustomersView（条走插槽 交接条=）。
 * 以前没交接直接回视图、有交接换成 Fragment，根节点一变 CustomersView 被重挂、条要再刷一次才出现
 */
describe("客户页交接条：始终同一棵树", () => {
  const page = readFileSync("src/app/(app)/customers/page.tsx", "utf8");
  const view = readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
  it("页面末尾无条件返回视图，不再按有没有交接换根", () => {
    expect(page).not.toMatch(/if \(!交接[^\n]*\) return 视图/);
    expect(page.trimEnd().endsWith("return 视图;\n});")).toBe(true);
    expect(page).not.toMatch(/<>\s*<HandoverPending/);
  });
  it("交接条从插槽传进 CustomersView，没交接时给空数组（组件自己不画）", () => {
    expect(page).toContain("交接条={企 ? <><DeniedNote 话={新建拦 ?? 导入拦} /><HandoverPending 等我确认={交接?.等我确认 ?? []} 我发起的={交接?.我发起的 ?? []}");
  });
  it("CustomersView 在页头之前画 交接条；HandoverPending 里没有东西时 return null", () => {
    expect(view).toMatch(/\{交接条\}\s*<PageHead/);
    const h = readFileSync("src/app/(app)/customers/HandoverPending.tsx", "utf8");
    expect(h).toMatch(/if \(!等我确认\.length && !我发起的\.length && !留着的\.length && !待审\.length && !审说\.size && !驳回的\.length && !另审中\.length\) return null/);
  });
  it("F-078b 看板视图：市场角色整页换成 项目页 的那一支，也在看板上面挂同一个 HandoverPending（同一份 待确认的交接 数据）", () => {
    const 支 = page.slice(page.indexOf("if (((市场角色 || 被挡转来)"), page.indexOf("if (要项目视图 && !市场角色)"));
    expect(支).not.toBe("");
    expect(支).toContain("待确认的交接()");
    // 点左栏回到的那条看不到了、送回这一支时也有那句话（T-0903）
    expect(支).toContain('<LandingNote 路径="/customers" />');
    expect(支).toMatch(/<HandoverPending 等我确认=\{交接们\.等我确认\} 我发起的=\{交接们\.我发起的\}/);
    // 条作为 顶条 传进 项目页（页首由 ProjectsView 画），返回的还是那一个 ProjectsView 元素：外面不再包 Fragment（包了按 props 取页数据的用例会取不到）
    expect(支).toMatch(/return 项目页\(me, sp as 项目页参数, undefined, \{ \.\.\.落, 顶条: 条 \}\)/);
    expect(支).not.toMatch(/<>\s*\{条\}/);
    expect(readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8")).toMatch(/\{顶条\}/);
    // 这一支的前提（市场角色 / 被挡转来）都已含企业版，不另加 企业版() 调用（capability-guard 基线）
    expect(支).not.toMatch(/(?:企业版\(\)|有规矩\("[^"]+"\))\) return 项目页\(/);
  });
  it("F-078b 普通角色的看板视图走 CustomersView，交接条不受 看板体 影响", () => {
    const 前 = view.slice(0, view.indexOf("{交接条}"));
    // 交接条那一行之前最近一处 看板体 判断都不包着它
    expect(view).toMatch(/\{交接条\}\s*<PageHead/);
    expect(前.lastIndexOf("看板体 !== undefined &&")).toBeLessThan(前.lastIndexOf("return (\n    <>"));
  });
});
