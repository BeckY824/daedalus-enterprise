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
    expect(page.trimEnd().endsWith("return 视图;\n}")).toBe(true);
    expect(page).not.toMatch(/<>\s*<HandoverPending/);
  });
  it("交接条从插槽传进 CustomersView，没交接时给空数组（组件自己不画）", () => {
    expect(page).toContain("交接条={企 ? <HandoverPending 等我确认={交接?.等我确认 ?? []} 我发起的={交接?.我发起的 ?? []}");
  });
  it("CustomersView 在页头之前画 交接条；HandoverPending 里没有东西时 return null", () => {
    expect(view).toMatch(/\{交接条\}\s*<PageHead/);
    const h = readFileSync("src/app/(app)/customers/HandoverPending.tsx", "utf8");
    expect(h).toMatch(/if \(!等我确认\.length && !我发起的\.length && !留着的\.length\) return null/);
  });
});
