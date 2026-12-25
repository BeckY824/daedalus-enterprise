/**
 * T-0491 全局搜索每组「看全部」（E-1448 / E-1467「做」）：去处、显示条件、列表页认同一个参数。
 * 纯函数 + 源码接线守卫（真渲染见 ent-gsearch-all.ui.test.ts，真库范围见 ent-gsearch-all-db.test.ts）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 看全部去处, 看全部组 } from "@/lib/global-search-all";

const 读 = (p: string) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

describe("看全部去处：每组带着搜索词进对应列表", () => {
  it("客户、联系人、项目各去自己的列表，同一个参数名 keyword", () => {
    expect(看全部去处("客户", "甲公司", true)).toBe("/customers?keyword=%E7%94%B2%E5%85%AC%E5%8F%B8");
    expect(看全部去处("联系人", "13900", true)).toBe("/contacts?keyword=13900");
    expect(看全部去处("项目", "一期", true)).toBe("/projects?keyword=%E4%B8%80%E6%9C%9F");
  });
  it("词前后空格去掉；特殊字符编码", () => {
    expect(看全部去处("客户", "  a&b=c ", true)).toBe("/customers?keyword=a%26b%3Dc");
  });
  it("项目：用户记过看板 / 列表就听他的（不带参数）；没记过（取不到）进列表视图", () => {
    expect(看全部去处("项目", "x1", true)).toBe("/projects?keyword=x1");
    expect(看全部去处("项目", "x1", false)).toBe("/projects?keyword=x1&vw=list");
  });
  it("客户页的列表 / 看板由 cookie 定，不带视图参数；联系人只有列表", () => {
    expect(看全部去处("客户", "x1", false)).toBe("/customers?keyword=x1");
    expect(看全部去处("联系人", "x1", false)).toBe("/contacts?keyword=x1");
  });
  it("只有客户 / 项目 / 联系人三组有看全部（设置组、最近访问没有列表）", () => {
    expect([...看全部组]).toEqual(["客户", "项目", "联系人"]);
  });
});

describe("接线守卫", () => {
  it("服务端：每组多取一条判「超上限」，返回 超 标记；展示仍只给上限条", () => {
    const s = 读("src/app/(app)/global-search.ts");
    expect(s).toMatch(/export type 全局搜索结果 = \{[^}]*超\?:/);
    expect(s).toMatch(/每组上限 \+ 1/);
    expect(s).toMatch(/超: \{/);
  });
  it("CommandBar：看全部放在组标题行右侧，只在 超 为真时出，文字就是「看全部」，点了关浮层并带词跳转", () => {
    const c = 读("src/components/CommandBar.tsx");
    expect(c).toContain("看全部去处");
    expect(c).toMatch(/cmdk-sec-all/);
    expect(c).toContain("看全部");
    expect(c).toMatch(/数据\??\.超/);
    expect(c).not.toMatch(/看全部[^\n]*title=/);
  });
  it("样式：组标题行是左右排开，看全部是次要链接（不加新颜色）", () => {
    const css = 读("src/app/styles/09-board-nav.css");
    expect(css).toMatch(/\.cmdk-sec-all\s*\{/);
    expect(css).toMatch(/\.cmdk-sec-h\s*\{[^}]*display:\s*flex/);
  });
  it("列表页都认 keyword：客户页、联系人页、项目页（同一个参数名，各一处读）", () => {
    expect(读("src/app/(app)/customers/search-params.ts")).toMatch(/keyword\?: string/);
    expect(读("src/app/(app)/contacts/page.tsx")).toMatch(/keyword\?: string/);
    expect(读("src/app/(app)/projects/board-page.tsx")).toMatch(/项目页参数 = \{ keyword\?: string/);
  });
  it("项目页：地址带 vw=list（没记过看法时）临时进列表，不改存下的看法", () => {
    const v = 读("src/app/(app)/projects/ProjectsView.tsx");
    expect(v).toMatch(/get\("vw"\) === "list"/);
  });
});
