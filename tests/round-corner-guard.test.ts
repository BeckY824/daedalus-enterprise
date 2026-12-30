/**
 * 圆角守卫（用户 12-25「尽量不要用方框，该用方框的地方还是要用」）。
 * 单独站着的块（整圈边框 / 描边环，或铺底带内边距）要有圆角（--r-*）；该方的在下面逐个点名写理由。
 * 读法是静态的：同一个类在任何规则里给过非 0 圆角就算有。认不出的：铺底但没写内边距的块、只靠 width/height 撑开的块。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 源, 去注释 } from "./css-read";

const 文件们 = (d: string, 后缀: RegExp): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === "generated" ? [] : 文件们(path.join(d, e.name), 后缀)) : 后缀.test(e.name) ? [path.join(d, e.name)] : []);
const 拆 = (选: string) => { const out: string[] = []; let 深 = 0, c = ""; for (const ch of 选) { if (ch === "(") 深++; if (ch === ")") 深--; if (ch === "," && !深) { out.push(c.trim()); c = ""; } else c += ch; } return [...out, c.trim()]; };
/** 选择器最后那一截里的类；没有类的用最后两截当名字 */
const 键 = (p: string) => {
  let 深 = 0, i = p.length - 1;
  for (; i >= 0; i--) { if (p[i] === ")") 深++; else if (p[i] === "(") 深--; else if (!深 && /[ >+~]/.test(p[i])) break; }
  const 尾 = p.slice(i + 1).replace(/:(not|has)\([^()]*(\([^()]*\))?[^()]*\)/g, "").replace(/::?[a-z-]+(\([^)]*\))?/g, "");
  return 尾.match(/\.[\w-]+/g) ?? [p.replace(/:root/g, "").trim().split(/[ >+~]+/).slice(-2).join(" ")];
};
/** 结尾单独一个 :is(a, b) 的拆开算（分段控件那条） */
const 展开 = (p: string) => { const m = p.match(/^(.* ):is\(([^()]*)\)$/); return m ? 拆(m[2]).map((x) => m[1] + x) : [p]; };
type 规则 = { 文件: string; 选: string[]; 体: string };
const 读规则 = (css: string, 文件 = ""): 规则[] => [...去注释(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((m) => ({ 文件, 选: 拆(m[1].trim().replace(/\s+/g, " ")), 体: m[2] })).filter((r) => !/^(from|to|\d)/.test(r.选[0]));

const 有框 = /(?<![-\w])(border|outline)\s*:(?!\s*(0\b|none))[^;]*(solid|dashed|var\(--draft\)|var\(--bw\))|(?<![-\w])border-style\s*:\s*(solid|dashed)|box-shadow\s*:\s*(inset\s+)?0(px)?\s+0(px)?\s+0(px)?\s+\d/;
const 铺底 = /(?<![-\w])background(-color)?\s*:(?!\s*(none|transparent|inherit|unset|0\b))/;
const 内边距 = /(?<![-\w])padding\s*:(?!\s*(0(px)?\s*(;|$|!)|0 0\b))/;
const 归零 = /(?<![-\w])border-radius\s*:\s*0(px)?\s*(;|$|!)/;
const 给圆 = /(?<![-\w])border(-[a-z]+)*-radius\s*:(?!\s*0(px)?\s*(;|$|!))/;

/** 返回「文件 选择器」：块没圆角的 + 写了 border-radius: 0 的 */
function 方的(规则们: 规则[]) {
  const 圆过 = 规则们.filter((r) => 给圆.test(r.体)).flatMap((r) => r.选.flatMap(展开).map(键));
  const 缺 = new Set<string>(), 零 = new Set<string>();
  for (const r of 规则们) {
    if (归零.test(r.体)) r.选.forEach((p) => 零.add(`${r.文件} ${p}`));
    else if (!/border-radius\s*:/.test(r.体) && (有框.test(r.体) || (铺底.test(r.体) && 内边距.test(r.体))))
      for (const p of r.选) { const k = 键(p); if (!圆过.some((q) => q.every((c) => k.includes(c)))) 缺.add(`${r.文件} ${p}`); }
  }
  return { 缺: [...缺].sort(), 零: [...零].sort() };
}

/** 该方的。键是「文件 选择器」去掉开头的 :root；改了选择器、补了圆角就从这里删掉 */
const 方框: Record<string, string> = {
  "styles/28-plain.css .ant-tag.ant-tag.ant-tag:not(.ant-tag-solid, .ant-tag-disabled, .kit-chip)": "标签没底没框，只有字：留圆角会在裁切时切掉末字的角（T-1625）",
  "styles/12-antd-skin.css .list-wmod .cust-ponly-list": "表格：和下面的客户表一样通到白卡两边",
  "../packs/board/ui/overview/review-cards.css .data-shell-body .btodo-wrap > .btodo-strip": "纸面：数字条是一条，不套框",
  "../packs/board/ui/overview/review-cards.css .data-shell-body .rtalk-bar > .fdots": "纸面：点阵和筛选一行，不套卡底",
  "styles/16-pool.css .data-shell-body .rv-sheet :is(.btodo-list, .rbk-card, .ant-card.rb-mod-card)": "纸面：复盘那几块不画白卡",
  "(app)/tri-state-ui.css .tri-不计时": "同一元素还有 .tri-tag（胶囊）",
  "styles/02-base-auth.css .auth-main": "登录页半屏，贴屏幕边",
  "styles/02-base-auth.css .auth-side": "登录页半屏，贴屏幕边",
  "styles/02-base-auth.css .auth-solo .auth-main": "登录页整屏",
  "styles/03-shell.css .rail": "左栏，贴屏幕边",
  "styles/03-shell.css :root:root:not([data-mode=\"dark\"]) :is(.rail-on-bg, .rail-fav-i.on, .rail-item:has(> .nav-pend), .rail-fav-i:has(> .nav-pend))": "描边环画在左栏行上，圆角由 .rail-item 给",
  "styles/05-record.css .proj-fill-foot": "弹框底部通栏按钮条",
  "styles/07-dashboard.css .pbat-done": "同一元素还有 .pbat（卡片圆角）",
  "styles/13-ai-float-cd.css .prop-claim-card.ant-alert": "纸面：建档查重提示不套框，上下各一条细线",
  "styles/12-antd-skin.css .cd-seg > button.on": "圆角在 .cd-seg > button 上",
  "styles/13-ai-float-cd.css .ai-fab-done": "浮标里的 span 一律正圆（.ai-fab > span）",
  "styles/13-ai-float-cd.css .ai-fab-dot": "浮标里的 span 一律正圆（.ai-fab > span）",
  "styles/13-ai-float-cd.css .cth-rec-tag": "antd Tag，胶囊",
  "styles/18-nav-mobile.css .profile-suggest-head": "浮层里的通栏吸顶条",
  "styles/18-nav-mobile.css .profile-suggest-one-bar": "浮层里的通栏条",
  "styles/19-shell-1207.css .state-full": "整页底色",
  "../packs/board/ui/overview/review-cards.css .data-shell-body .btodo-list > .btodo-notice": "卡里的说明，去掉了框和底",
  "../packs/board/ui/overview/review-cards.css .data-shell-body .btodo-wrap > .btodo-cards": "透明外层，里面每格才是圆角卡",
  "../packs/board/ui/overview/review-cards.css .data-shell-body .rkpi": "透明外层，里面每格才是圆角卡",
  "(app)/settings/settings.css .set .set-body .ant-card.ant-card-bordered": "设置页拍平的卡：无框无底，外层 .set-body 是圆角",
  "(app)/settings/settings.css .set .set-body .ant-collapse": "设置页拍平的折叠面板：无框无底",
  "(app)/settings/settings.css .set .set-body .ant-collapse > .ant-collapse-item": "折叠面板里的行",
  "styles/13-ai-float-cd.css .crec-modal :is(.ant-modal-container, .ant-modal-content)": "手机整屏弹框，贴屏幕边",
  "styles/14-cust-detail-d.css .chan-dash-warn li": "列表行，只有下分隔线",
  "styles/04-common.css .shell > .main:has(.page-head):has(:is(.list-wmod, .wmod-page))": "手机整页就是那块壳，贴屏幕边（桌面是圆角）",
  "styles/04-common.css .shell > .main:has(.slot-skel.wmod-page)": "手机整页加载骨架，贴屏幕边（桌面是圆角）",
  "styles/04-common.css .shell > .main:has(.wmod-page.state-page)": "手机整页空态 / 出错页，贴屏幕边（桌面是圆角）",
  "styles/19-shell-1207.css .shell:has(.rec-page) > .main": "手机整页就是那块壳，贴屏幕边（桌面是圆角）",
  "styles/16-pool.css .ais": "步骤条：无框无底",
  "styles/16-pool.css .cli-paper .cli-ck .cli-frame": "手机对话纸面整屏，无框",
  "styles/17-settings-leads.css .btodo-col-h > .btodo-col-n": "一个数字：无框无底",
  "styles/19-shell-1207.css .cli-ck .cli-frame": "对话区内层框整个去掉，外面是圆角白卡",
  "../packs/finance/ui/invoicing/board/batches.css .bt-scroll": "手机上表格拆成一张张圆角卡，外层没有底色",
  "styles/19-shell-1207.css .list-wmod .ant-table-wrapper .ant-table": "表格通栏铺到白块两边",
  "styles/19-shell-1207.css .list-wmod .ant-table-wrapper .ant-table-container": "表格通栏铺到白块两边",
  "styles/19-shell-1207.css .wmod.ant-card .ant-table-wrapper .ant-table": "卡片里的表格不另画圆角",
  "styles/21-1208.css .cd-empty-card > .cd-empty": "无底；外层空态卡是圆角并裁切",
  "styles/21-1208.css .set-body .set-body": "套在圆角白块里的内层：无框无底",
  // 12-26：切换条没有槽、没有滑块，选中只加粗加字下一条短蓝线（--tab-mark）；标签是圆点加字
  "../packs/coach/ui/script-library/script-library-page.css .slib-tabs a[aria-current=\"page\"]": "切换条选中格：无框无底，字下短蓝线",
  "styles/06-visual-system.css .data-shell-tabs .ant-tabs-tab-active": "切换条选中格：字下短蓝线",
  "styles/06-visual-system.css .tabs-pill > .ant-tabs-nav .ant-tabs-tab-active": "切换条选中格：字下短蓝线",
  "styles/19-shell-1207.css .quick-days .seg-pill-i[aria-pressed=\"true\"]": "切换条选中格：字下短蓝线",
  "styles/19-shell-1207.css .ant-segmented :is(.ant-segmented-thumb, .ant-segmented-item-selected)": "切换条选中格：字下短蓝线",
  "styles/19-shell-1207.css :is(.ant-segmented, .seg-pill)": "切换条没有外槽",
  "styles/19-shell-1207.css .cd-pj-pills > .cd-pj-pill.on": "切换条选中格：字下短蓝线",
  "styles/19-shell-1207.css :is(.wmod, .set-sec) .dl-card": "白模块里的列表行，只有行间细线",
  "styles/14-cust-detail-d.css .proj-wrap .bk-list:not(.is-col) > .bk-card": "列表行，只有行间分隔线",
  "styles/14-cust-detail-d.css .proj-amount-card .proj-info-row": "列表行，只有行间分隔线",
  "styles/28-plain.css :is(.amt-price, .fin-block > .ant-card-body) > .ant-card": "嵌在外层卡里的内层：无框无底，卡和卡之间只有细线",
  "styles/19-shell-1207.css .proj-stage-nodes > .proj-stage-exit": "贴在阶段条右端的遮底，无框",
};
const 短 = (s: string) => s.replace(/(^| )(:root)+(:not\(#_\))? /, "$1");

const 全部 = 文件们(源, /\.css$/).flatMap((f) => 读规则(fs.readFileSync(f, "utf8"), path.relative(path.join(源, "app"), f).replaceAll("\\", "/")));
const 结果 = 方的(全部);

describe("独立的块要圆角，该方的逐个点名", () => {
  it("守卫认得出方框", () => {
    const r = 方的(读规则(".a { border: 1px solid red } .b { background: red; padding: 4px } .c { border-radius: 0 } .d { border: 1px solid; } .x .d { border-radius: var(--r-ctl) } .e { border: 0; background: none; padding: 4px }"));
    expect(r).toEqual({ 缺: [" .a", " .b"], 零: [" .c"] });
  });
  it("样式表：没圆角的框 / 铺底块、border-radius: 0 都要在名单里", () => {
    const 多 = [...结果.缺, ...结果.零].map(短).filter((k) => !方框[k]);
    expect(多, "加 border-radius: var(--r-ctl|card|pop|tag)；确实该方（拼在一起的格子、通栏条、贴屏幕边、表格、纸面）就加进「方框」写理由").toEqual([]);
  });
  it("名单没有过期条目", () => {
    const 有 = new Set([...结果.缺, ...结果.零].map(短));
    expect(Object.keys(方框).filter((k) => !有.has(k))).toEqual([]);
  });
  it("tsx 内联样式：带边框、或铺底带内边距的要写 borderRadius", () => {
    const 错: string[] = [];
    for (const f of 文件们(源, /\.tsx$/)) {
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(/style=\{\{/g)) {
        let i = m.index + m[0].length, 深 = 1;
        for (; i < s.length && 深; i++) { if (s[i] === "{") 深++; else if (s[i] === "}") 深--; }
        const o = s.slice(m.index + m[0].length, i - 1);
        const 框 = /\bborder:\s*[^,}]*(solid|dashed)/.test(o) || (/\bbackground(Color)?:\s*(?!["'`](none|transparent))/.test(o) && /\bpadding:/.test(o));
        if (框 && !/borderRadius/.test(o)) 错.push(`${path.relative(源, f)}:${s.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(错).toEqual([]);
  });
});
