/** 1214A-ui18 纯函数：合并框号码去重（T-0260）、回收站已并入沉底（T-0267）、合并框去硬边样式文件（T-0260） */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { 号码去重 } from "@/app/(app)/customers/[id]/merge-phones";
import { 已并入沉底 } from "@/app/(app)/settings/trash-order";

describe("合并框号码去重", () => {
  it("同一个手机写了几种写法只留第一个", () => {
    expect(号码去重(["13800000001", "138 0000 0001", "+86 138-0000-0001", "8613800000001"])).toEqual(["13800000001"]);
  });
  it("不同号码都留；空串、空白丢掉；顺序按先出现", () => {
    expect(号码去重(["13800000002", "", "  ", "13800000001", "13800000002"])).toEqual(["13800000002", "13800000001"]);
  });
  it("微信号 / 邮箱按去空格、不分大小写比", () => {
    expect(号码去重(["Wx_abc", "wx_abc ", "A@b.com", "a@B.com"])).toEqual(["Wx_abc", "A@b.com"]);
  });
  it("没有号码 = 空数组", () => {
    expect(号码去重([])).toEqual([]);
  });
});

describe("回收站已并入沉底", () => {
  it("已并入的排最后，其余各自保持原顺序", () => {
    const 行 = [{ id: "a", 已并入: { id: "x" } }, { id: "b" }, { id: "c", 已并入: { id: "y" } }, { id: "d" }];
    expect(已并入沉底(行).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });
  it("不改原数组", () => {
    const 行 = [{ id: "a", 已并入: { id: "x" } }, { id: "b" }];
    已并入沉底(行);
    expect(行.map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("合并框去硬边", () => {
  it("merge-soft.css 把对比表、已核对勾选、申请两家框的 1px 边去掉，且由两个页面入口引", () => {
    const css = fs.readFileSync("src/app/(app)/customers/merge-soft.css", "utf8");
    for (const 选 of [".mrg-cmp ", ".mrg-check ", ".mrq-two "]) expect(css).toMatch(new RegExp(`\\.mrg-modal ${选.replace(".", "\\.")}\\{ border: 0;`));
    expect(fs.readFileSync("src/app/(app)/customers/dupes/page.tsx", "utf8")).toContain('import "../merge-soft.css"');
    expect(fs.readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8")).toContain('import "../merge-soft.css"');
  });
});
