/* 1213A UI-01 底盘 + 统计看板余项（静态守卫，不度量）：
   1-五-1/2/3 深色三穿帮的 token 仍挂在现在的页面样式上（细节断言在 dark-mode.test.ts）；
   1-一-3 卡点「级别与影响」一行省略；1-一-4 漏斗极小值 4px 小圆角矩形；2-一-3a 切 Tab 地址栏同步（已有，钉住）。 */
import { describe, expect, it } from "vitest";
import { 换页签查询 } from "@/packs/board/lib/board-todos";
import fs from "node:fs";
import path from "node:path";

const 读 = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const 样 = (n: string) => 读(`src/app/styles/${n}`);

describe("UI-01 · 1-五 深色（现在的页面仍走 token）", () => {
  it("全周期漏斗 / 渠道漏斗 / 预警点 / 滚动条都吃底盘 token，没有写死回浅色值", () => {
    expect(样("06-visual-system.css")).toMatch(/\.pfun-c3 \{ fill: var\(--chart-blue-3\); \}/);
    expect(样("08-lists.css")).toContain(".chan-fun-l0 { background: var(--chart-blue-2); }");
    expect(样("14-cust-detail-d.css")).toMatch(/\.chan-dot\.is-warn \{ background: var\(--warn-mark\); \}/);
    expect(样("04-common.css")).toContain("background: var(--scrollbar-thumb);");
    expect(读("src/app/dark.css")).toMatch(/--funnel-bar-p: 55%;/);
  });
});

describe("1-一-3 卡点「级别与影响」一行省略", () => {
  it("列表那一列和卡片上的影响都不换行：nowrap + 省略号；全文走 Tooltip（不加原生 title）", () => {
    const 面 = 读("src/app/(app)/projects/BlockerPanel.tsx");
    expect(面).toContain('className="rbk-tbl-lvl"');
    expect(面).toContain('className="rbk-tbl-lvl-t"');
    expect(面).toContain('className="bk-imp"');
    expect(面).toMatch(/<Tooltip title=\{`\$\{b\.type\} · \$\{b\.impact\}`\}/);
    const 表 = 样("15-cust-list-la-lb.css");
    expect(表).toMatch(/\.rbk-tbl-lvl-t \{[^}]*overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
    expect(表).toMatch(/\.bk-imp \{[^}]*text-overflow: ellipsis; white-space: nowrap;/);
  });
});

describe("1-一-4 漏斗极小值", () => {
  it("全周期漏斗有数就至少占一点、圆角 4px，0 不画", () => {
    const 漏 = 读("src/packs/board/ui/overview/ProjectFunnel.tsx");
    expect(漏).toMatch(/Math\.max\(\(n \/ 头\) \* 100, 5\)/);
    expect(漏).toMatch(/g\.count > 0 && <rect [^\n]*rx="4"/);
  });
});

describe("2-一-3a 复盘切 Tab 地址栏同步（已有，钉住）", () => {
  it("点页签 = router.push 新地址（刷新 / 后退停在原页签），别的页签的参数清掉", () => {
    const 壳 = 读("src/packs/board/ui/overview/DataShell.tsx");
    expect(壳).toMatch(/const 换页签 = \(k: string\) => \{[\s\S]*?router\.push\(url, \{ scroll: false \}\)/);
    expect(壳).toContain("换页签查询(底(), 读页签(tab))"); // 底() = 还没落定的那条地址，没有就是当前地址（T-1765）
    const q = 换页签查询("tab=talk&t=30&m=VISIT&p=2&ownerId=u1", "todo");
    expect([q.get("tab"), q.get("m"), q.get("p"), q.get("ownerId")]).toEqual(["todo", null, null, "u1"]);
  });
});
