/**
 * T-0919 守卫：src/app/(app) 下每个页面都用灰底 + 圆角白块（.wmod-page / DataList 白底 / .rec-page / 首页卡片）。
 * 从 page.tsx 顺着 import 找（只走 app/(app) 里的文件；公共组件自己带白块不算这一页用了）。
 * 「待换」名单只许变短：换好的页必须从名单里删掉，新页面不许往里加。
 */
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const 根 = path.resolve("src/app/(app)");
/** 乙包的页面（wt/1222b-ui-round-b），换一页删一行。设置页是两栏导航自成一套，两包都没列，留着等定 */
const 待换 = [
  "contacts", "customers/dupes", "customers/merge-requests", "feishu-inbox", "follow-ups/plans", "invoicing", "objections",
  "pool/approvals", "projects/attach", "projects/cold", "projects/handover", "settings",
];
const 待换上限 = 12;
const 认 = /["'`\s](?:wmod-page|list-wmod|wmod|rec-page)["'`\s$]|\s白底(?:[\s=>]|$)/m;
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
    for (const m of 源.matchAll(/(?:from|import\()\s*["']((?:\.{1,2}|@\/app\/\(app\))\/[^"']+)["']/g)) {
      const 底 = m[1].startsWith("@/") ? path.resolve("src", m[1].slice(2)) : path.resolve(path.dirname(f), m[1]);
      const 到 = [`${底}.tsx`, path.join(底, "index.tsx")].find((x) => fs.existsSync(x));
      if (到?.startsWith(根)) 队.push(到);
    }
  }
  return false;
}
const 结果 = 页面们(根).map((f) => ({ 页: path.relative(根, path.dirname(f)), 有: 用了(f) }));

it("每个页面都用圆角白块（乙包还没换的列在「待换」）", () => {
  expect(结果.length).toBeGreaterThan(20);
  expect(结果.filter((x) => !x.有 && !待换.includes(x.页)).map((x) => x.页), "这些页面没用圆角白块：外层加 .wmod-page、块加 .wmod（见 19-shell-1207.css），列表给 DataList 传 白底").toEqual([]);
});
it("「待换」只许变短：换好的、已经没有的页要从名单删掉", () => {
  expect(待换.filter((p) => !结果.some((x) => x.页 === p && !x.有)), "这些已经换好了，从「待换」里删掉，并把上限调小").toEqual([]);
  expect(待换.length).toBeLessThanOrEqual(待换上限);
});
