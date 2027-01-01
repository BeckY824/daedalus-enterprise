/**
 * 急修：渠道页「列」菜单大半列显示成「[object Object]」（title 是 JSX 的列被 String(c.title)）。
 * 守卫：① 列显示名对各种 title 形状都给出可读文字；② 源码里不许再对列 title 做 String() / 模板字符串当名字。
 * 不连库；col-label 是纯函数。
 */
import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import fs from "node:fs";
import { 列显示名 } from "@/lib/col-label";

const Tip = ({ children }: { title?: unknown; children?: unknown }) => h("span", null, children as never);

describe("列显示名", () => {
  it("列名优先；字符串 title；JSX title 取 children 而不取 Tooltip 的 title；都没有退回 key", () => {
    expect(列显示名({ 列名: "甲", title: "乙" })).toBe("甲");
    expect(列显示名({ title: "乙", key: "k" })).toBe("乙");
    expect(列显示名({ title: h(Tip, { title: "说明文字" }, h("span", { className: "nowrap" }, "投入产出比")), key: "k" })).toBe("投入产出比");
    expect(列显示名({ title: h(Tip, { title: "说明" }, "累计运营天数"), key: "k" })).toBe("累计运营天数");
    expect(列显示名({ title: h("span", { title: "x" }, "可开票金额"), key: "k" })).toBe("可开票金额");
    expect(列显示名({ title: h("span", null, ["签约", "金额"]), key: "k" })).toBe("签约金额");
  });
  it("取不到文字时不出 [object Object]、不为空", () => {
    expect(列显示名({ title: h("span", null), key: "产出比" })).toBe("产出比");
    expect(列显示名({ title: { a: 1 }, key: 3 })).toBe("未命名列");
    expect(列显示名({ title: "[object Object]", key: "k" })).toBe("k");
    expect(列显示名({ title: undefined })).toBe("未命名列");
  });
});

describe("源码守卫", () => {
  it("DataList 的列菜单不再 String(c.title)", () => {
    const s = fs.readFileSync("src/components/DataList.tsx", "utf8");
    expect(s).not.toMatch(/String\(\s*c\.title\s*\)/);
    expect(s).toContain("列显示名(c)");
  });
  it("没有页面把列 title 直接拼进字符串（String(*.title) / ${*.title} 且对象是列）", () => {
    const 坏: string[] = [];
    const 走 = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = `${d}/${f.name}`;
      if (f.isDirectory()) 走(p);
      else if (/View\.tsx$|DataList\.tsx$/.test(f.name)) {
        fs.readFileSync(p, "utf8").split("\n").forEach((l, i) => { if (/(?<![\p{L}\p{N}_])(c|col|column|列)\.title\b/u.test(l) && /String\(|\$\{|\.join\(/.test(l) && !/c\.title === ""/.test(l)) 坏.push(`${p}:${i + 1}`); });
      }
    } };
    走("src/app"); 走("src/components"); 走("src/packs");
    expect(坏).toEqual([]);
  });
});
