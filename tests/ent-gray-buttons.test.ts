/** 灰底钮全站换掉、对话列表玻璃底、四道缝（12-25 用户）：钉住原规则 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读 = (f: string) => readFileSync(`src/${f}`, "utf8");

describe("灰底钮和中栏", () => {
  it("行内小钮、加号钮不铺灰底；灰着的发送钮是淡蓝", () => {
    expect(读("app/styles/19-shell-1207.css")).toMatch(/\.sc-act \{ border: 0; background: none; color: var\(--act\)/);
    expect(读("app/styles/19-shell-1207.css")).toContain(".sc-act-sub { color: var(--text-muted)");
    expect(读("app/styles/20-home-final.css")).toContain(".cli-frame .cli-plus { border: 0; border-radius: 50%; background: none; box-shadow: none;");
    expect(读("app/styles/07-dashboard.css")).toContain(".cli-send:disabled { background: var(--brand); color: var(--on-ink); opacity: .45;");
  });
  it("按键提示不常摆", () => {
    expect(读("app/(app)/dashboard/ComposerParts.tsx")).not.toContain("cli-hints-keys");
  });
  it("玻璃版中栏半透、选中行墨色字；左栏右侧不再另留缝", () => {
    const 令牌 = 读("app/styles/01-tokens.css");
    expect(令牌).toContain("--shell-pane-bg: rgb(255 255 255 / 66%)");
    expect(令牌).toContain(":root { --shell-pane-bg: var(--shell-card-bg); }"); // 12-26：电脑宽三栏同一种材质
    expect(令牌).toContain("--shell-card-bg: rgb(255 255 255 / 40%)");
    expect(令牌).toContain("--shell-pane-on-bg: rgb(37 99 235 / 12%)");
    expect(读("app/styles/20-home-final.css")).toContain(".chat-row.on:hover { background: var(--shell-pane-on-bg); color: var(--ink); }");
    expect(读("app/styles/19-shell-1207.css")).toContain("padding-left: var(--shell-card-gap); padding-right: 0;");
  });
});
