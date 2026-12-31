import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { 拼列表地址 } from "@/lib/url-filters";
import { 统计和结局标参 } from "@/app/(app)/projects/open-chip";

/* F-073 遗留：stat / open / onlyNew 随翻页、排序、改筛选回传；清除筛选清掉它们 */
const 条件 = { keyword: "", phase: "", createdFrom: "d1", stat: "1", open: "1", onlyNew: "1", sort: "" };
const 参 = (u: string) => new URL(u, "http://x").searchParams;

describe("F-073 口径参数随重建链接回传", () => {
  it("翻第 2 页：stat / open / onlyNew 仍在，筛选条件不变", () => {
    const q = 参(拼列表地址("/projects", 20, { ...条件, page: 2, pageSize: 20 }));
    expect(q.get("page")).toBe("2");
    for (const k of ["stat", "open", "onlyNew"]) expect(q.get(k)).toBe("1");
    expect(q.get("createdFrom")).toBe("d1");
  });
  it("排序 / 改别的筛选：照样带着；标签去掉只去那一个", () => {
    const q = 参(拼列表地址("/projects", 20, { ...条件, sort: "created-asc", keyword: "x" }));
    expect(q.get("stat")).toBe("1");
    expect(q.get("open")).toBe("1");
    const 去 = 参(拼列表地址("/projects", 20, { ...条件, stat: "" }));
    expect(去.has("stat")).toBe(false);
    expect(去.get("open")).toBe("1");
  });
  it("清除筛选（全部置空）：三个都不含", () => {
    const 空 = Object.fromEntries(Object.keys(条件).map((k) => [k, ""]));
    const u = 拼列表地址("/projects", undefined, 空);
    expect(u).toBe("/projects");
  });
  it("服务端把三个参数回给界面、页头有可去掉的标签、翻页 / 重置都走 拼列表地址（源码守卫）", () => {
    const list = fs.readFileSync("src/lib/project/list.ts", "utf8");
    // 按语义断言：stat（企业版才回，允许 1 / 2）、open、onlyNew 三个都在回给界面的筛选对象里
    expect(list).toMatch(/stat: 企 && \(sp\.stat === "1" \|\| sp\.stat === "2" \|\| sp\.stat === "3"\) \? sp\.stat : ""/);
    expect(list).toMatch(/open: sp\.open === "1" \|\| \(企 && sp\.open === "mine"\) \? sp\.open : ""/);
    expect(list).toMatch(/onlyNew: sp\.onlyNew === "1" \? "1" : ""/);
    const v = fs.readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    expect(v).toContain("统计和结局标参(filters.open, filters.node, 名下).map((a) => 口径标(...a))");
    expect(统计和结局标参("", "", undefined).some((a) => a[0] === "stat" && a[1] === "仅统计口径" && a[3] === undefined)).toBe(true);
    expect(v).toMatch(/apply\(\{ \[键\]: "" \}\)/);
    const h = fs.readFileSync("src/lib/url-filters.ts", "utf8");
    expect(h).toMatch(/去\(\{ \.\.\.f, page, pageSize \}\)/);
    expect(h).toMatch(/setF\(Object\.fromEntries\(Object\.keys\(f\)\.map\(\(k\) => \[k, ""\]\)\) as F\)/);
  });
});
