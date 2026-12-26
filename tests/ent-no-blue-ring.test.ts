/**
 * T-0901 静态守卫（用户 12-23：「完全禁止这种框出现，影响美感」）：全站可点的东西不许画蓝框。
 *   1. 样式文件里凡是画出一圈品牌色的（四边边框、outline、不带位移的影，动画里的也算），不管挂在什么状态上，都要在下面的名单里逐条登记；
 *      和自己的底同色的实心块不算圈，单边的线（页签下划线、行首竖条）不算圈
 *   2. 焦点怎么显示只在 styles/24-focus.css 定：别处的焦点态连灰圈也不许画（报错红圈、名单里的输入框除外）
 *   3. tsx 里写的内联样式和 theme.ts 同样查；type="primary" + ghost 靠 24-focus.css 的公共规则兜底，这里钉住那条规则
 *   4. 原生输入框要接上细边：新加一个就来登记它的焦点样式写在哪
 * 名单按整条选择器写死，别用前缀放一片，也别为了过守卫往里加可点的东西
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { globals, 去注释 } from "./css-read";

const 根 = path.resolve(__dirname, "..");
const 描边款 = ":root:root :is(.ant-input-outlined, .ant-input-number-outlined, .ant-select-outlined, .ant-picker-outlined)";
const 名单: Record<string, string[]> = {
  "正在打字的框": [
    ":root:root .pane-search:focus-within", // 框里只有一格 input，没有按钮
    ".cli-input:has(textarea:focus)",
    `html:root:root[data-mode="dark"] .cli-frame .cli-input:has(textarea:focus)`, // 同上，深色压过补的那圈细边
    ".rec-composer:has(.ant-input-borderless input:focus)",
    `${描边款}:not([class*="-status-error"], [class*="-status-warning"], [class*="-disabled"], :disabled):is(:focus, :focus-within, [class*="-focused"])`,
    ":root:root :is(.rs-pick, .rs-save, .receive-leave) input:focus", ":root:root .cp-input:focus",
    ":root:root .list-bar .ant-input-affix-wrapper:focus-within", ":root:root .ant-select.fp-sel:where(:not(.rbk-sheet *, .data-shell-who-sheet *)).ant-select-outlined.ant-select-focused", ":root:root .list-bar :is(.ant-select.ant-select-outlined, .ant-input-affix-wrapper).ant-select-focused",
    ":root:root .chat-row-edit", ":root:root .cli-head-in", // 改名时才出现的输入框
  ],
  // 选中样（不是悬停、焦点）：当前页码白底蓝框，「选中只用边框」
  "选中样": [":root:not(#_) .ant-pagination .ant-pagination-item-active",
    ".ant-table-tbody > tr.ant-table-row-selected > td:first-child::before", ".ant-table-tbody > tr.ant-table-row-selected > td:last-child::before"], // 勾中的行一整圈圆角框的两头
  "真在拖文件": [".cli-input.is-drop", ":root:root .att-panel.is-drop", ".att-panel .ant-upload-drag.ant-upload-drag-hover"],
  "点不了的信息条、标签、转圈": [
    ".rec-plan", ".cli-paste", ".list-sel", ".list-xsel", ".dock-ctx", ".follow-ai", ":root:root .pool-note", ".rs-confirm", ".rs-lead",
    ".ship-steps-row li.is-now .ship-steps-dot", // 发货进度当前步的圆点，只是状态记号，整排没有可点的东西
    ".cust-level-A", ".rs-match-中", ".rs-match-dev-优先", ".rs-node-ring",
  ],
};
const 准 = new Set(Object.values(名单).flat());

/** 按顶层的分隔符拆，括号里的不拆 */
function 拆(s: string, 符: RegExp): string[] {
  const r: string[] = []; let 深 = 0, 段 = "";
  for (const c of s) { if (c === "(" || c === "[") 深++; if (c === ")" || c === "]") 深--; if (符.test(c) && !深) { r.push(段); 段 = ""; } else 段 += c; }
  return [...r, 段].map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
}
const 品牌 = /var\(--brand(-line|-deep)?\)|var\(--ant-color-primary(-[a-z]+)*\)|#(1677ff|0a66d8|0850a8|b9d2f2|6b95ff)\b|rgba?\( ?(10|22|107)[ ,]+(102|119|149)[ ,]+(216|255)\b/i;
const 无 = /^(none|0[a-z]*|unset|transparent)$/;
type 声明 = [string, string];
const 声明们 = (体: string): 声明[] => 拆(体, /;/).map((d) => { const i = d.indexOf(":"); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).replace(/!important/, "").trim()]; });
/** 不带位移、有扩散或模糊的影 = 圈；单位写不写、写什么都认 */
const 圈层 = (值: string) => 拆(值, /,/).filter((层) => {
  if (/^var\(--focus-ring\)$/.test(层)) return true;
  const 数 = 拆(层, /\s/).filter((x) => /^-?[\d.]+[a-z]*$/i.test(x)).map(parseFloat);
  return 数.length >= 3 && !数[0] && !数[1] && (数[2] > 0 || (数[3] ?? 0) > 0);
});
const 圈 = ([名, 值]: 声明, 只认蓝: boolean): boolean => {
  const 蓝 = (x: string) => !只认蓝 || 品牌.test(x) || x.includes("--focus-ring");
  if (名 === "outline" || 名 === "outline-color") return !拆(值, /\s/).some((x) => 无.test(x)) && 蓝(值);
  if (名 === "box-shadow") return 圈层(值).some((x) => 蓝(x) && !/--danger|--error/.test(x));
  if (/^border(-color)?$/.test(名)) return 品牌.test(值) && !(名 === "border" && 无.test(拆(值, /\s/)[0]));
  return false;
};
const 焦点 = /:focus(-visible|-within)?(?![\w-])|-focus(ed)?(?![\w-])/;

export function 查(css: string): string[] {
  const 坏: string[] = [];
  for (const m of 去注释(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const 体 = 声明们(m[2]);
    const 底 = 体.filter(([k]) => /^background(-color)?$/.test(k)).map(([, v]) => v);
    for (const 选 of 拆(m[1].replace(/^[\s\S]*;/, ""), /,/)) {
      if (准.has(选)) continue;
      // :not(:focus) 这类是排除，不算这个状态
      const 是焦点 = 焦点.test(选.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ""));
      for (const d of 体) {
        if (/^border/.test(d[0]) && 底.some((b) => 拆(d[1], /\s/).includes(b))) continue; // 边和底同色 = 实心块
        if (圈(d, !是焦点)) 坏.push(`${选} { ${d.join(": ")} }`);
      }
    }
  }
  return 坏;
}
/** tsx / ts 里的内联样式 */
const 内联准 = [/^src\/app\/\(app\)\/customers\/import-steps\.tsx: border: "1px solid var\(--brand-line\)"$/, /^src\/app\/\(app\)\/customers\/\[id\]\/FollowUpForm\.tsx: border: "1px solid var\(--brand-line\)"$/];
export const 查内联 = (码: string): string[] => [...码.matchAll(/\b(border|borderColor|outline|outlineColor|boxShadow|\w*(?:BorderColor|OutlineColor|Shadow))["']?\s*[:=]\s*("[^"\n]*"|'[^'\n]*'|`[^`\n]*`|[^,;}\n]+)/g)]
  .filter(([, , 值]) => 品牌.test(值) || /\bBRAND\b|\bpalette\.brand(Line|Deep)?\b/.test(值)).map(([, 名, 值]) => `${名}: ${值.trim()}`);

const 列 = (...样: string[]) => execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "-co", "--exclude-standard", ...样], { cwd: 根, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((f) => f.startsWith("src/") && fs.existsSync(path.join(根, f)));
const 读 = (f: string) => fs.readFileSync(path.join(根, f), "utf8");

describe("T-0901 可点的东西不画蓝框", () => {
  const 样式们 = 列("*.css"), 代码们 = 列("*.tsx", "*.ts");
  it("全部样式文件：画了品牌色圈的都在名单里", () => {
    expect(样式们.length).toBeGreaterThan(20);
    expect(样式们.flatMap((f) => 查(读(f)).map((x) => `${f}: ${x}`))).toEqual([]);
  });
  it("名单里没有已经不用的条目", () => {
    const 有 = new Set(样式们.flatMap((f) => [...去注释(读(f)).matchAll(/([^{}]+)\{/g)].flatMap((m) => 拆(m[1].replace(/^[\s\S]*;/, ""), /,/))));
    expect([...准].filter((x) => !有.has(x))).toEqual([]);
  });
  it("tsx / ts 里的内联样式和 theme.ts 不画品牌色圈", () => {
    expect(代码们.length).toBeGreaterThan(200);
    expect(代码们.flatMap((f) => 查内联(读(f)).map((x) => `${f}: ${x}`)).filter((x) => !内联准.some((r) => r.test(x)) && !/^src\/lib\/theme\.ts: activeShadow: /.test(x))).toEqual([]);
    // antd 默认悬停、按下描品牌蓝边：两档都要在 theme.ts 里换掉
    expect(读("src/lib/theme.ts")).toMatch(/defaultHoverBorderColor: palette\.fieldLine,[\s\S]*defaultActiveBorderColor: palette\.fieldLine,/);
  });
  it("守卫认得出旧写法，也放过该留的", () => {
    for (const s of [
      ".a:focus-visible { outline: 2px solid var(--brand); }", ".a:focus { box-shadow: var(--focus-ring); }", ".x { color: red; } .a.on { border-color: var(--brand-line); }", '.a[aria-selected="true"] { box-shadow: inset 0 0 0 1px var(--brand-line); }',
      "@keyframes k { 35% { box-shadow: 0 0 0 3px var(--brand-line); } }", ".q-on { border: 1px solid var(--brand); }", ".a.on { box-shadow: 0px 0px 0px 2px var(--brand); }", ".a.on { box-shadow: 0 0 0 .1rem var(--brand); }", ".a:hover { box-shadow: 0 0 8px var(--brand); }",
      ".a.on { border-color: rgb(10, 102, 216); }", ".a.on { border-color: rgb(10 102 216 / 0.5); }", ".a.on { border-color: var(--ant-color-primary); }", ".a.is-open { border-color: var(--brand); }", '.a[aria-expanded="true"] { border-color: var(--brand); }', ".a:target { outline: 1px solid var(--brand); }",
      "@keyframes k { from { outline: 2px solid var(--brand); } }", ".receive-cal-day { border: 1px solid var(--brand-line); background: var(--brand-bg); }", ".ls-ho-card-focus { box-shadow: 0 0 0 2px var(--line); }", ".rec-composer:focus-within { border-color: var(--brand); }", ".dock.dock-float:has(.cli-input:focus-within) { outline: 1.5px solid var(--brand); }",
    ]) expect(查(s), s).toHaveLength(1);
    for (const s of [
      ".a:focus { outline: none; }", ".a:focus { outline: none !important; }", ".a:focus { outline: 0px; }", ".tab.on { border-bottom-color: var(--brand); }", ".cli-input.is-drop { outline: 1px dashed var(--brand); }", ".a.on { box-shadow: 0 1px 2px rgb(0 0 0 / 0.1); }", ".cli-input:has(textarea:focus) { border-color: var(--brand); }",
      ".btn:hover { background: var(--brand); border-color: var(--brand); }", ".a:focus { box-shadow: var(--error-ring); }", ".a:focus { box-shadow: 0 0 0 3px var(--danger); }", ".a.on { box-shadow: inset 3px 0 0 var(--brand); }", ".a:hover:not(:focus-within) { border-color: var(--line); }",
    ]) expect(查(s), s).toEqual([]);
    for (const s of ['style={{ border: "1px solid var(--brand)" }}', "style={{ boxShadow: `0 0 0 2px ${BRAND}` }}", "defaultHoverBorderColor: palette.brand,", "outline: '2px solid #0a66d8'"]) expect(查内联(s), s).toHaveLength(1);
    for (const s of ['borderLeft: "3px solid var(--brand)"', 'border: "1px solid var(--line)", color: "var(--brand)"', "borderRadius: 8, color: BRAND"]) expect(查内联(s), s).toEqual([]);
  });
  it("公共规则在，而且排在全局样式最后：焦点叠灰、幽灵按钮浅底无边、上传框悬停灰边、点按不闪", () => {
    const 序 = [...读("src/app/globals.css").matchAll(/^@import "([^"]+)"/gm)].map((m) => m[1]);
    expect(序.at(-1)).toBe("./styles/24-focus.css");
    const 公共 = 去注释(读("src/app/styles/24-focus.css"));
    expect(公共).toMatch(/background-image: linear-gradient\(var\(--focus-tint\), var\(--focus-tint\)\)/);
    expect(公共).toMatch(/\.ant-btn-color-primary:is\(\.ant-btn-variant-outlined, \.ant-btn-variant-dashed\) \{ border-color: transparent; background-color: var\(--brand-bg\); color: var\(--act\);/);
    expect(公共).toMatch(/\.ant-upload-drag:hover:not\(\.ant-upload-drag-hover, \.ant-upload-disabled\) \{ border-color: var\(--field-line-hover\); \}/);
    expect(globals.slice(0, globals.indexOf("\n}"))).toMatch(/-webkit-tap-highlight-color: transparent;/);
  });
  it("水波在 antd 配置里关（包在组件树外的 Modal.confirm 也关），不靠样式藏", () => {
    const 配 = 读("src/components/AntdConfig.tsx");
    expect(配.match(/wave=\{关水波\}/g)).toHaveLength(2);
    expect(配).toMatch(/const 关水波 = \{ disabled: true \}/);
    expect(globals).not.toMatch(/ant-wave/);
  });
  it("原生输入框都接了焦点样式", () => {
    const 全 = globals + 样式们.filter((f) => !f.startsWith("src/app/styles/")).map(读).join("\n");
    // 文件 → [个数, 焦点样式（或去掉自带框、由外层画细边）写在哪条规则]
    const 登记: Record<string, [number, string]> = {
      "src/app/(app)/coach-preview/CoachPreviewView.tsx": [1, ":root:root .cp-input:focus"],
      "src/app/(app)/dashboard/ChatHead.tsx": [1, ":root:root .cli-head-in"],
      "src/app/(app)/dashboard/ConversationList.tsx": [1, ":root:root .chat-row-edit"],
      "src/app/(app)/settings/ReceiveCalendar.tsx": [2, ":root:root :is(.rs-pick, .rs-save, .receive-leave) input:focus"],
      "src/app/(app)/settings/SettingsView.tsx": [1, ".set-search:focus"],
      "src/components/AskBox.tsx": [1, ".cli-input:has(textarea:focus)"],
      "src/components/CommandBar.tsx": [1, ".cmdk-in input"],
      "src/components/CustomerRoster.tsx": [1, ".pane-search:focus-within"],
      "src/components/ProjectRoster.tsx": [1, ".pane-search:focus-within"],
      "src/components/research/ResearchRun.tsx": [5, ":root:root :is(.rs-pick, .rs-save, .receive-leave) input:focus"],
    };
    const 有: Record<string, number> = {};
    for (const f of 代码们.filter((x) => x.endsWith(".tsx"))) {
      const n = [...读(f).matchAll(/<(input|textarea|select)\b(?=[\s>/])(?=([\s\S]{0,400}))/g)].filter((m) => !/^[^<]*?type="(file|checkbox|radio|hidden|range|color)"/.test(m[2])).length;
      if (n) 有[f] = n;
    }
    expect(有).toEqual(Object.fromEntries(Object.entries(登记).map(([f, [n]]) => [f, n])));
    for (const [, 选] of Object.values(登记)) expect(全).toContain(选);
  });
  it("切换条的落地高亮类和计时不再有，没人读的 landed=1 不再带", () => {
    expect(globals).not.toMatch(/cd-pj-flash/);
    expect(读("src/app/(app)/customers/[id]/ProjectZone.tsx")).not.toMatch(/cd-pj-flash|落地亮毫秒|useLandingFlash/);
    expect(读("src/app/(app)/projects/new/ProjectWizard.tsx")).not.toMatch(/landed/);
  });
});
