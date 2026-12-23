/**
 * T-0901 静态守卫（用户 12-23：「完全禁止这种框出现，影响美感」）：全站可点的东西不许再画蓝框。
 *   1. 焦点怎么显示只在 styles/24-focus.css 定：别处的 :focus / :focus-visible / :focus-within 不许写 outline（none / 0 除外）、不许写带扩散的影、不许写品牌色边框
 *   2. 选中 / 按下 / 悬停态不许画品牌色圈（四边边框、outline、带扩散的影）；单边的线（页签下划线、行首竖条）不是框，放过
 *   3. 动画里不许画圈
 * 白名单只有正在打字的框和拖放提示，各写理由。别为了过守卫往里加可点的东西
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { globals, 去注释 } from "./css-read";

const 根 = path.resolve(__dirname, "..");
const 白名单: [RegExp, string][] = [
  [/^(:root)*\s*\.pane-search:focus-within$/, "名单搜索框：正在打字"],
  [/^\.rec-composer:focus-within$/, "记沟通输入框：正在打字"],
  [/\.cli-input:focus-within\)?$/, "对话输入框：正在打字"],
  [/\.ant-input-outlined, \.ant-input-number-outlined, \.ant-select-outlined, \.ant-picker-outlined\)/, "antd 输入框 / 下拉框 / 日期框"],
  [/^:root:root \.list-bar (:is\(\.ant-select|\.ant-input-affix-wrapper:focus-within)/, "列表筛选条的下拉和搜索框"],
  [/\.is-drop$/, "拖文件 / 拖卡片时的提示框"],
];
/** 逗号分开，括号里的不拆 */
export function 拆选择器(s: string): string[] {
  const r: string[] = []; let 深 = 0, 段 = "";
  for (const c of s) { if (c === "(" || c === "[") 深++; if (c === ")" || c === "]") 深--; if (c === "," && !深) { r.push(段); 段 = ""; } else 段 += c; }
  return [...r, 段].map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
}
const 声明们 = (体: string) => 体.split(";").map((d) => d.replace(/\s+/g, " ").trim()).filter(Boolean);
const 品牌 = /var\(--brand(-line|-deep)?\)|#1677ff|#0a66d8/i;
/** 有扩散的影 = 圈（0 0 0 Npx，N>0） */
const 圈影 = (d: string) => /^box-shadow:/.test(d) && /(^|[ ,(])0 0 0 (?!0(px)?[ ,)])[\d.]+px/.test(d);
const 焦点影 = (d: string) => 圈影(d) || /^box-shadow:.*var\(--focus-ring\)/.test(d);
const 轮廓 = (d: string) => /^outline(-color)?:/.test(d) && !/^outline: ?(none|0)$/.test(d);
const 蓝边 = (d: string) => /^border(-color)?:/.test(d) && 品牌.test(d);
const 焦点 = /:focus(-visible|-within)?(?![\w-])/;
const 选中 = /\.(on|is-on|active|is-active|sel|is-sel|selected|is-selected|cur|is-cur|current|picked|is-picked|checked|is-checked)(?![\w-])|-(on|active|selected|checked)(?![\w-])|\[aria-(selected|pressed|checked|current)|:checked|:hover|:active/;

export function 查(css: string): string[] {
  const 坏: string[] = [];
  for (const m of 去注释(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const 帧 = /^\s*((from|to|[\d.]+%)\s*,?\s*)+$/.test(m[1]);
    for (const 选 of 帧 ? [m[1].trim()] : 拆选择器(m[1])) {
      if (白名单.some(([r]) => r.test(选))) continue;
      // :not(:hover) 这类是排除，不算这个状态
      const 净 = 选.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "");
      for (const d of 声明们(m[2])) {
        const 是焦点 = 焦点.test(净);
        if ((是焦点 && (轮廓(d) || 焦点影(d) || 蓝边(d))) || (选中.test(净) && ((轮廓(d) && 品牌.test(d)) || (圈影(d) && 品牌.test(d)) || 蓝边(d))) || (帧 && 圈影(d) && 品牌.test(d))) 坏.push(`${选} { ${d} }`);
      }
    }
  }
  return 坏;
}

describe("T-0901 可点的东西不画蓝框", () => {
  const 文件们 = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "-co", "--exclude-standard", "*.css"], { cwd: 根, encoding: "utf8" }).split("\n").filter((f) => f.startsWith("src/") && fs.existsSync(path.join(根, f)));
  it("全部样式文件：焦点、选中、悬停、动画都不画蓝框", () => {
    expect(文件们.length).toBeGreaterThan(20);
    expect(文件们.flatMap((f) => 查(fs.readFileSync(path.join(根, f), "utf8")).map((x) => `${f}: ${x}`))).toEqual([]);
  });
  it("守卫认得出旧写法，也放过该留的", () => {
    for (const s of [".a:focus-visible { outline: 2px solid var(--brand); }", ".a:focus { box-shadow: var(--focus-ring); }", ".x, .a.on { border-color: var(--brand-line); }", '.a[aria-selected="true"] { box-shadow: inset 0 0 0 1px var(--brand-line); }', "@keyframes k { 0%, 35% { box-shadow: 0 0 0 3px var(--brand-line); } }", ".q-on { border: 1px solid var(--brand); }"]) expect(查(s), s).toHaveLength(1);
    for (const s of [".a:focus { outline: none; }", ".tab.on { border-bottom-color: var(--brand); }", ".pipe-col.is-drop { outline: 1px dashed var(--brand); }", ".a.on { box-shadow: 0 1px 2px rgb(0 0 0 / 0.1); }", ".cli-input:focus-within { border-color: var(--brand); }"]) expect(查(s), s).toEqual([]);
  });
  it("公共规则在，而且排在全局样式最后", () => {
    const 序 = [...fs.readFileSync(path.join(根, "src/app/globals.css"), "utf8").matchAll(/^@import "([^"]+)"/gm)].map((m) => m[1]);
    expect(序.at(-1)).toBe("./styles/24-focus.css");
    expect(globals).toMatch(/\.ant-wave \{ display: none; \}/);
    expect(globals).toMatch(/background-image: linear-gradient\(var\(--focus-tint\), var\(--focus-tint\)\)/);
  });
  it("切换条的落地高亮类和计时不再有", () => {
    expect(globals).not.toMatch(/cd-pj-flash/);
    expect(fs.readFileSync(path.join(根, "src/app/(app)/customers/[id]/ProjectZone.tsx"), "utf8")).not.toMatch(/cd-pj-flash|落地亮毫秒|useLandingFlash/);
  });
});
