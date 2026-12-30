/* 界面小包 21（1214A）静态钉子：渠道列表个数千分位（T-0249）、渠道页样式文件接线。度量类断言在 ui21-1214a-channel-review.ui.test.ts */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const 视图 = 读("src/packs/channels/ui/ChannelsView.tsx");

describe("T-0249 渠道列表个数一律千分位", () => {
  it("表格里的个数不再直接写 {n} / {v} / {有效}（走 千分）", () => {
    expect(视图).toContain('const 千分 = (n: number) => n.toLocaleString("zh-CN");');
    expect(视图).not.toMatch(/className="chan-num">\{(?:n|v|有效)\}</);
    expect(视图).toMatch(/className="chan-num">\{千分\(n\)\}<\/(?:span|Link)>/);
  });
  it("0 个数仍走「—」柔灰（muted），不写 0", () => {
    expect(视图).toContain('const 无 = <span className="muted chan-empty">—</span>;');
    expect(视图).toContain("if (n <= 0) return 无;");
  });
});

describe("渠道页白卡样式接线（T-0236 / T-0240）", () => {
  it("page.tsx 引 chan-cell-cards.css；组件不直接 import css", () => {
    expect(读("src/app/(app)/channels/page.tsx")).toContain('import "@/packs/channels/ui/chan-cell-cards.css";');
    expect(视图).not.toMatch(/import\s+["'][^"']+\.css["']/);
  });
  it("两块是白玻璃模块（12-26 用户） + 漏斗 subgrid", () => {
    const 表 = 读("src/packs/channels/ui/chan-cell-cards.css");
    expect(表).toMatch(/\.chan-dash \.chan-dash-cell \{[^}]*var\(--glass-line\)[^}]*box-shadow: var\(--glass-shadow\)/);
    expect(表).toMatch(/\.chan-dash-fun > li \{[^}]*grid-template-columns: subgrid/);
  });
});
