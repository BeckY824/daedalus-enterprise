import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { 换市场视图 } from "@/lib/customers-view-pref";

/** UI-1208e B2：市场角色「客户列表 / 我分出去的」同页切换，视图写在地址 view=out 上；默认列表；胶囊只走 token */
const 读 = (p: string) => readFileSync(p, "utf8");

function 假页(search: string) {
  vi.stubGlobal("location", { pathname: "/customers", search });
  const push = vi.fn();
  const refresh = vi.fn();
  return { push, refresh };
}
afterEach(() => vi.unstubAllGlobals());

describe("切换后 URL 可直达（路由仍是 /customers）", () => {
  it("切到我分出去的 = 同路由加 view=out，筛选留着、页码排序去掉", () => {
    const r = 假页("?keyword=a&page=3&sort=level-asc&scope=mine");
    换市场视图("out", r, ["scope"]);
    expect(r.push).toHaveBeenCalledWith("/customers?keyword=a&view=out");
  });
  it("切回客户列表 = 去掉 view，光秃秃时回 /customers", () => {
    const r = 假页("?view=out");
    换市场视图("list", r);
    expect(r.push).toHaveBeenCalledWith("/customers");
  });
  it("地址没变就 refresh，不重复压历史", () => {
    const r = 假页("?view=out");
    换市场视图("out", r);
    expect(r.refresh).toHaveBeenCalled();
    expect(r.push).not.toHaveBeenCalled();
  });
});

describe("默认是列表，只有 view=out 或被挡转来（hl）才画我分出去的", () => {
  const 页 = 读("src/app/(app)/customers/page.tsx");
  it("page.tsx 判定", () => {
    expect(页).toContain('if (sp.hl || (市场角色 && sp.view === "out"))');
    expect(页).not.toMatch(/记 === undefined\)\)\) \{\s*\n\s*\/\/ 页头/);
  });
  it("上一页 / 下一页的取页函数同一判定", () => {
    expect(读("src/app/(app)/customers/[id]/adjacent.ts")).toContain('(raw.hl || (市场角色 && raw.view === "out"))');
  });
  it("我分出去的这一边的筛选、翻页、重置都带着 view=out", () => {
    const v = 读("src/app/(app)/projects/ProjectsView.tsx");
    expect(v).toMatch(/useUrlFilters\([^\n]*换回客户列表 \? \{ \[市场视图参数\.键\]: 市场视图参数\.我分出去的 \}/);
    expect(读("src/lib/url-filters.ts")).toContain("固定");
  });
});

describe("胶囊只用 token", () => {
  const css = 读("src/app/globals.css");
  const 段 = css.split("\n").filter((l) => l.includes(".mkt-seg-c"));
  it("有这两条且不写裸色、不写 !important", () => {
    expect(段.length).toBeGreaterThanOrEqual(2);
    for (const l of 段) {
      expect(l).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(l).not.toMatch(/\brgba?\(/);
      expect(l).not.toContain("!important");
    }
  });
  it("两处切换都挂了胶囊 class，且没写行内 style", () => {
    for (const p of ["src/app/(app)/projects/ProjectsView.tsx", "src/app/(app)/customers/CustomersView.tsx"]) {
      const 行 = 读(p).split("\n").filter((l) => l.includes('aria-label="客户列表 / 我分出去的"'));
      expect(行.length).toBeGreaterThan(0);
      for (const l of 行) { expect(l).toContain('className="mkt-seg-c"'); expect(l).not.toContain("style="); }
    }
  });
});
