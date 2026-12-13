/**
 * 界面小包 19：⌘K「正在搜」时回车排队（T-0279）、「+」菜单不关自动翻转（T-0270）。源码接线守卫：
 * 回车在 搜着 时只记「排队」不跳；首批结果回来（搜着 变回 false）才走一次；改字 / 关浮层清掉排队。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (p: string) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

describe("⌘K 回车排队", () => {
  const c = 读("src/components/CommandBar.tsx");
  it("回车在搜着时排队、不直接走", () => {
    expect(c).toMatch(/if \(搜着\) \{ 排队\.current = true; return; \}\s*走\(\);/);
  });
  it("结果就绪后只走一次，改字或关浮层清掉排队", () => {
    expect(c).toMatch(/if \(排队\.current && !搜着\) \{ 排队\.current = false; 走\(\); \}/);
    expect(c).toMatch(/useEffect\(\(\) => \{ 排队\.current = false; \}, \[词, open\]\)/);
  });
});

describe("「+」菜单靠 antd 自动翻转，视口不够就向上弹", () => {
  it("不关 autoAdjustOverflow", () => {
    const p = 读("src/app/(app)/dashboard/ComposerPlus.tsx");
    expect(p).not.toMatch(/autoAdjustOverflow\s*=\s*\{?\s*false/);
    expect(p).toMatch(/<Dropdown[\s\S]{0,80}trigger=\{\["click"\]\}/);
  });
});
