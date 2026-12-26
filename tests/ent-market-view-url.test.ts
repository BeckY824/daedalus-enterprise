import { 读全局样式 } from "./css-read";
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
    expect(页).toContain('if (sp.hl || (市场角色 && (sp.view === "out" || 要项目视图)))');
    // T-1214：「项目」视图只认地址 view=projects，不带 view 仍是客户列表
    expect(页).toContain("const 要项目视图 = sp.view === 项目视图参数.值 &&");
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

describe("「我分出去的」不记住视图（用户 12-08：每次进列表）", () => {
  it("切视图不写 cookie、localStorage、sessionStorage", () => {
    const 写 = vi.fn();
    const 存 = { setItem: vi.fn(), getItem: vi.fn(() => null) };
    const doc = {} as { cookie: string };
    Object.defineProperty(doc, "cookie", { set: 写, get: () => "" });
    vi.stubGlobal("document", doc);
    vi.stubGlobal("localStorage", 存);
    vi.stubGlobal("sessionStorage", 存);
    const r = 假页("");
    换市场视图("out", r);
    换市场视图("list", 假页("?view=out"));
    expect(写).not.toHaveBeenCalled();
    expect(存.setItem).not.toHaveBeenCalled();
  });
  it("先进过 ?view=out，再从侧栏 / 直接进 /customers：地址不带 view，服务端只看地址", () => {
    const 外壳 = 读("src/components/AppShell.tsx");
    expect(外壳).toContain('{ key: "/customers"');
    expect(外壳).not.toContain("view=out");
    const 页 = 读("src/app/(app)/customers/page.tsx");
    // 判定只读 sp.view；cookie 只给「列表 / 看板」那对（客户页看法键），不碰 view
    expect(页).toContain('sp.view === "out"');
    expect(页).not.toMatch(/cookies\(\)\)\.get\([^)]*(view|市场视图)/);
    const 市场段 = 页.slice(页.indexOf("const 市场角色 ="), 页.indexOf("?ownerId= 是"));
    expect(市场段).not.toMatch(/cookies|localStorage|sessionStorage|客户页看法键/);
  });
  it("存地址的只有详情页「回到列表」（不经侧栏），侧栏入口是固定的 /customers", () => {
    const 外壳 = 读("src/components/AppShell.tsx");
    expect(外壳).not.toMatch(/useRememberedLists|地址们\[/);
  });
  it("没有任何地方把 view=out 存进服务端偏好", () => {
    const 偏好 = 读("src/lib/customers-view-pref.ts");
    const 起 = 偏好.indexOf("export function 换市场视图");
    expect(起).toBeGreaterThan(-1);
    // 只看这一个函数：后面的 离开项目视图 记的是「列表 / 看板」cookie，不是 view=out
    const 换市场 = 偏好.slice(起, 偏好.indexOf("\n}\n", 起));
    expect(换市场).not.toMatch(/cookie|localStorage|sessionStorage/);
  });
});

describe("胶囊只用 token", () => {
  const css = 读全局样式();
  const 段 = css.split("\n").filter((l) => l.includes(".mkt-seg-c"));
  // 12-26 切换条统一为字下蓝线：选中项的浅雾灰底那条撤了，只剩外槽这一条
  it("只剩外槽一条，白底柔影，且不写裸色、不写 !important", () => {
    expect(段.length).toBe(1);
    expect(段[0]).toContain("background: var(--panel); box-shadow: var(--sc-edge), var(--sc-bar-shadow);");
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
