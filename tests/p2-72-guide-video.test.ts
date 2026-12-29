/** 7.2 短视频抽屉：片单现在为空 = 任何节点都不显示入口；片单项必须是本站路径；组件只在有片时出入口。无日期、不碰库。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 全部节点 } from "@/lib/enterprise/guide-core";
import { 引导视频表, 取引导视频 } from "@/lib/enterprise/guide-video";

describe("7.2 引导视频", () => {
  it("片单现在是空的：五个节点都没有入口", () => {
    expect(Object.keys(引导视频表)).toEqual([]);
    for (const n of 全部节点) expect(取引导视频(n)).toBeNull();
    expect(取引导视频(null)).toBeNull();
  });
  it("有片且是本站路径才出", () => {
    expect(取引导视频("import", { import: { 标题: "导入", 地址: "/videos/import.mp4" } })).toEqual({ 标题: "导入", 地址: "/videos/import.mp4" });
  });
  it("外站、协议相对、反斜杠、含空白、空标题一律不出", () => {
    for (const 地址 of ["https://x.test/a.mp4", "//x.test/a.mp4", "/\\x.test", "/a b.mp4", "javascript:1", ""]) {
      expect(取引导视频("ai", { ai: { 标题: "t", 地址 } }), 地址).toBeNull();
    }
    expect(取引导视频("ai", { ai: { 标题: "  ", 地址: "/a.mp4" } })).toBeNull();
  });
  it("引导卡只在 取引导视频 有值时才渲染入口，且不新增企业版 / 日期判断", () => {
    const s = readFileSync("src/components/guide/GuideCard.tsx", "utf8");
    expect(s).toMatch(/视频 && \(/);
    expect(s).not.toMatch(/(?:企业版|有规矩)\(|new Date|Date\.now/);
    expect(readFileSync("src/lib/enterprise/guide-video.ts", "utf8")).not.toMatch(/(?:企业版|有规矩)\(|new Date|Date\.now|20\d\d-\d\d-\d\d/);
  });
});
