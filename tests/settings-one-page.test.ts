/**
 * 设置页「一页连续」（12-07）守卫：
 *   - 目录 = 段集合：SettingsView 里每个栏 key 都有说明、有分组、正文按同一份列表出段（id=key）；
 *   - ?tab=key 落到该段（纯函数）；
 *   - 全员角色按部门分组（同名部门带上级路径、无部门组在最后）。
 * 没有日历日期，也不依赖时钟。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 段新位置 } from "@/lib/enterprise/settings-groups";
import { 按部门分组, 落到哪一段, 部门路径 } from "@/lib/enterprise/settings-page";

const 源 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/settings/SettingsView.tsx"), "utf8");
const 说明源 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/settings/seg-words.ts"), "utf8");

describe("目录 = 段集合", () => {
  // 同一个 key 在互斥分支里可能写两行（如 quota），按集合去重
  const 目录键 = [...new Set([...源.matchAll(/\{ key: "([a-z-]+)", label:/g)].map((m) => m[1]))];
  const 说明键 = [...说明源.slice(说明源.indexOf("const 说明表")).matchAll(/^ {2}"?([a-z-]+)"?:/gm)].map((m) => m[1]);
  // 12-07 单 2a：段 → 组的表挪到 lib/enterprise/settings-groups.ts（段新位置），不再是 SettingsView 里的分组表
  const 分组键 = Object.keys(段新位置);

  it("每个栏 key 都有说明、都在分组表里（不会落到「其它」）", () => {
    // 目录 key（去重后）和分组表一一对应，段数不写死（合 main 带进新段会变）
    expect(目录键.length).toBe(分组键.length);
    expect([...目录键].sort()).toEqual([...说明键].sort());
    for (const k of 目录键) expect(分组键, `栏 ${k} 没进分组表（settings-groups 段新位置）`).toContain(k);
  });

  it("正文按目录出段：id=栏 key、带标题、可被 IntersectionObserver 认出", () => {
    expect(源).toMatch(/<section key=\{x\.key\} id=\{x\.key\} hidden=\{藏\} data-set-sec=\{x\.key\}/);
    expect(源).toMatch(/<h2 id=\{`set-h-\$\{x\.key\}`\} className="set-sec-h">\{x\.label\}<\/h2>/);
    // 一组一页：正文只摆当前组的段（本组段），不跟搜索走
    expect(源).toMatch(/const 摆段 = 只开关 \? 搜到的 : 本组段;/);
    // 目录按钮点了滚到段，不换路由
    expect(源).toMatch(/去\(x\.key, \{ 平滑: true \}\)/);
    // 注释里讲 router.replace 为什么不用，不算；「放弃并离开」放行待跳地址那一处（单 2b）是真的 router.push，单列
    const 去注释 = 源.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.includes('data-testid="set-leave-drop"')).join("\n");
    expect(去注释).not.toMatch(/router\.(push|replace)\(/);
  });

  it("每个懒挂载段都包了错误边界：一段出错不拖垮整页", () => {
    expect(源).toMatch(/<LazySeg 强=\{强挂\.has\(x\.key\)\}><SegBoundary 栏=\{x\.key\}>\{x\.children\}<\/SegBoundary><\/LazySeg>/);
  });

  it("设置不再有浮层：拦截路由和 SettingsModal 都不在", () => {
    const 根 = path.resolve(__dirname, "../src");
    expect(fs.existsSync(path.join(根, "app/(app)/@modal/(.)settings"))).toBe(false);
    expect(fs.existsSync(path.join(根, "components/SettingsModal.tsx"))).toBe(false);
  });
});

describe("?tab=key 落到该段", () => {
  const 段 = ["profile", "password", "org"];
  it("认得的 key 落到它；不认得、空、没写都不滚", () => {
    expect(落到哪一段("org", 段)).toBe("org");
    expect(落到哪一段("members", 段)).toBeNull();
    expect(落到哪一段("", 段)).toBeNull();
    expect(落到哪一段(null, 段)).toBeNull();
    expect(落到哪一段(undefined, 段)).toBeNull();
  });
});

describe("全员角色按部门分组", () => {
  const 部门 = [
    { id: "w", name: "外贸事业部", parentId: null, sort: 1 },
    { id: "ws", name: "销售部", parentId: "w", sort: 1 },
    { id: "n", name: "内贸事业部", parentId: null, sort: 2 },
    { id: "ns", name: "销售部", parentId: "n", sort: 1 },
    { id: "f", name: "财务部", parentId: null, sort: 3 },
    { id: "empty", name: "空部门", parentId: null, sort: 4 },
  ];
  const 人 = [
    { id: "1", deptId: null },
    { id: "2", deptId: "ns" },
    { id: "3", deptId: "ws" },
    { id: "4", deptId: "ns" },
    { id: "5", deptId: "f" },
    { id: "6", deptId: "已删除的部门" },
  ];
  const 组 = 按部门分组(人, 部门);

  it("同名部门带上级路径，唯一的部门只写部门名", () => {
    expect(部门路径(部门, "ws")).toBe("外贸事业部 / 销售部");
    expect(组.map((g) => g.标题)).toEqual(["外贸事业部 / 销售部", "内贸事业部 / 销售部", "财务部", "未分部门"]);
  });
  it("无部门（含部门已不存在）的归「未分部门」放最后；空部门不出组；组内顺序照旧", () => {
    expect(组[组.length - 1].成员.map((m) => m.id)).toEqual(["1", "6"]);
    expect(组.find((g) => g.标题 === "内贸事业部 / 销售部")!.成员.map((m) => m.id)).toEqual(["2", "4"]);
    expect(组.some((g) => g.标题 === "空部门")).toBe(false);
  });
  it("一个人都不少、不重复；没有无部门的人就没有最后那组", () => {
    expect(组.flatMap((g) => g.成员).map((m) => m.id).sort()).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(按部门分组(人.filter((m) => m.deptId === "f"), 部门).map((g) => g.标题)).toEqual(["财务部"]);
  });
});
