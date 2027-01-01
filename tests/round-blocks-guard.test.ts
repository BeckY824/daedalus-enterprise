/**
 * T-0919 守卫：src/app/(app) 下每个页面都用灰底 + 圆角白块（.wmod-page / DataList 白底 / .rec-page / 首页卡片）。
 * 从 page.tsx 顺着 import 找（只走 app/(app) 里的文件；公共组件自己带白块不算这一页用了）。
 * 「待换」名单只许变短：换好的页必须从名单里删掉，新页面不许往里加。
 */
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const 根 = path.resolve("src/app/(app)"), 包根 = path.resolve("src/packs");
/** 设置页是两栏导航自成一套，留着等定 */
const 待换: string[] = [];
const 待换上限 = 0;
const 认 = /["'`\s](?:wmod-page|list-wmod|wmod|rec-page)["'`\s$]|\s白底(?!=\{false\})(?:[\s=>]|$)/m;
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");

const 页面们 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name.startsWith("@") ? [] : 页面们(path.join(d, e.name))) : e.name === "page.tsx" ? [path.join(d, e.name)] : []);

function 用了(入口: string): boolean {
  const 看过 = new Set<string>(), 队 = [入口];
  while (队.length) {
    const f = 队.pop()!;
    if (看过.has(f)) continue;
    看过.add(f);
    const 源 = 去注释(fs.readFileSync(f, "utf8"));
    if (认.test(源)) return true;
    for (const m of 源.matchAll(/(?:from|import\()\s*["']((?:\.{1,2}|@\/app\/\(app\)|@\/packs)\/[^"']+)["']/g)) {
      const 底 = m[1].startsWith("@/") ? path.resolve("src", m[1].slice(2)) : path.resolve(path.dirname(f), m[1]);
      const 到 = [`${底}.tsx`, path.join(底, "index.tsx")].find((x) => fs.existsSync(x));
      if (到?.startsWith(根) || 到?.startsWith(包根)) 队.push(到);
    }
  }
  return false;
}
const 结果 = 页面们(根).map((f) => ({ 页: path.relative(根, path.dirname(f)), 有: 用了(f) }));

it("每个页面都用圆角白块（还没换的列在「待换」）", () => {
  expect(结果.length).toBeGreaterThan(20);
  expect(结果.filter((x) => !x.有 && !待换.includes(x.页)).map((x) => x.页), "这些页面没用圆角白块：外层加 .wmod-page、块加 .wmod（见 19-shell-1207.css），列表给 DataList 传 白底").toEqual([]);
});
it("「待换」只许变短：换好的、已经没有的页要从名单删掉", () => {
  expect(待换.filter((p) => !结果.some((x) => x.页 === p && !x.有)), "这些已经换好了，从「待换」里删掉，并把上限调小").toEqual([]);
  expect(待换.length).toBeLessThanOrEqual(待换上限);
});

/** 页面自己的样式里四边 1px 的框：现有这些是输入框、按钮、对照表和小提示；只许变短，不许拿它再画卡片 */
const 现有框 = [
  "components/customer/merge.css .mrg-cmp", "components/customer/merge.css .mrg-check", "components/customer/merge.css .mrg-order",
  "components/customer/detail-1210.css .cd-cold-choice", "customers/[id]/dupe-trail.css .dt-sum", "customers/[id]/dupe-trail.css .dt-body",
  "customers/[id]/history-changes.css .hist-entry", "customers/[id]/history-changes.css .hist-flt button", "customers/[id]/history-changes.css .hist-fold", "customers/[id]/history-changes.css .hist-sec",
  "settings/settings.css .receive-cal-nav, .receive-cal-gear", "settings/settings.css .receive-cal-day", "settings/settings.css .receive-cal-set", "settings/settings-frame.css .sw-chip",
  "projects/[id]/proof-card.css .pi-cross", "projects/[id]/proof-card.css .pi-ocr-img",
  // 12-26 用户：内容不直接落在大底上——渠道漏斗 / 分布、卡点看板卡是定稿的白玻璃模块，细边是模块本身的样子
  "packs/channels/ui/chan-cell-cards.css :root:root:root:root .chan-dash .chan-dash-cell", "packs/board/ui/overview/review-cards.css :root:root:root:root .data-shell-body .rbk .rbk-card",
  "packs/finance/ui/projects/id/finance/ShipSteps.css .ship-steps-dot", // 发货进度的 10px 圆点，不是卡
  "packs/coach/ui/coach-preview/coach-preview.css .cp-btn", "packs/coach/ui/coach-preview/coach-preview.css .cp-chip.btn", "packs/coach/ui/coach-preview/coach-preview.css .cp-input",
];
const 带框of = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /(?<![-\w])border:\s*1px/.test(m[2])).map((m) => m[1].trim().replace(/\s+/g, " "));
const 样式们 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 样式们(path.join(d, e.name)) : e.name.endsWith(".css") ? [path.join(d, e.name)] : []));
it("页面自己的样式不许再画四边 1px 的卡；去掉一处就从名单删一处", () => {
  expect(带框of("/* .x { border: 1px solid red } */ .y { border-top: 1px solid } .z { color: red; border: 1px solid }")).toEqual([".z"]);
  // 合并框样式搬到了 components/customer（T-1798），一起扫
  const 件根 = path.join(根, "../../components/customer");
  expect([根, 包根, 件根].flatMap((底) => 样式们(底).flatMap((f) => 带框of(fs.readFileSync(f, "utf8")).map((x) => `${底 === 包根 ? "packs/" : 底 === 件根 ? "components/customer/" : ""}${path.relative(底, f)} ${x}`))).sort()).toEqual([...现有框].sort());
});
