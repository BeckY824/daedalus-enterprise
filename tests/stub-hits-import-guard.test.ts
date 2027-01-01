/**
 * 界面用例里 esbuild 打桩的过滤正则必须至少配得上 src 里一个真实导入写法（T-1798 / T-1751）。
 * 动作文件搬家、相对路径改成 @/ 之后，旧正则一条都配不上，桩就悄悄失效：打进去的是真文件或自动空桩，用例设的返回值没人读。
 *
 * 认的写法：stub(正则, …)、桩(正则, …)、onResolve({ filter: 正则 })、for (const [filter, …] of 对子清单)；正则可以是字面量、for-of 数组里的字面量、
 * `new RegExp(模板)` 套字符串数组，或 helpers/action-stubs 的 客户项目动作 / 项目移交桩。别的写法直接红。
 * 名单「存量」只许减：修好一条删一行，上限同步调小。
 */
import { expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 客户项目动作, 项目移交桩 } from "./helpers/action-stubs";

const 根 = path.resolve(__dirname, "..");
const 走 = (d: string): string[] =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 走(`${d}/${e.name}`) : [`${d}/${e.name}`]));

const 导入串 = [
  ...new Set(
    走(`${根}/src`)
      .filter((f) => /\.(tsx?|mjs|jsx?)$/.test(f))
      .flatMap((f) => ts.preProcessFile(fs.readFileSync(f, "utf8"), true, true).importedFiles.map((i) => i.fileName)),
  ),
];
const 配得上 = (re: RegExp) => 导入串.some((s) => re.test(s));
const 转正则 = (字面量: string) => {
  const k = 字面量.lastIndexOf("/");
  return new RegExp(字面量.slice(1, k), 字面量.slice(k + 1));
};

/** 一份用例源码里的过滤正则（字面量写法原样返回）和认不出的写法 */
function 取正则(名: string, 源: string): { 正则: string[]; 认不出: string[] } {
  const sf = ts.createSourceFile(名, 源, ts.ScriptTarget.Latest, true);
  const 正则: string[] = [];
  const 认不出: string[] = [];
  let 成对 = false;
  /** 变量是某个 for-of 的循环变量时，返回那个 for-of */
  const 循环 = (n: ts.Node, 变量: string): ts.ForOfStatement | undefined => {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isForOfStatement(p) && new RegExp(`(^|[\\s\\[,])${变量}($|[\\s\\],])`).test(p.initializer.getText(sf))) return p;
    }
    return undefined;
  };
  const 收 = (e: ts.Expression) => {
    if (ts.isRegularExpressionLiteral(e)) return void 正则.push(e.text);
    if (ts.isIdentifier(e)) {
      if (e.text === "客户项目动作") return; // 下面单独核
      const f = 循环(e, e.text);
      if (f && f.expression.getText(sf) === "项目移交桩") return; // 下面单独核
      if (f && ts.isArrayLiteralExpression(f.expression) && f.expression.elements.every(ts.isRegularExpressionLiteral)) {
        return void 正则.push(...f.expression.elements.map((x) => (x as ts.RegularExpressionLiteral).text));
      }
    }
    if (ts.isNewExpression(e) && e.expression.getText(sf) === "RegExp" && e.arguments?.length === 1) {
      const t = e.arguments[0];
      if (ts.isTemplateExpression(t) && t.templateSpans.length === 1 && ts.isIdentifier(t.templateSpans[0].expression)) {
        const f = 循环(e, t.templateSpans[0].expression.text);
        if (f && ts.isArrayLiteralExpression(f.expression) && f.expression.elements.every(ts.isStringLiteral)) {
          for (const x of f.expression.elements) {
            正则.push(String(new RegExp(t.head.text + (x as ts.StringLiteral).text + t.templateSpans[0].literal.text)));
          }
          return;
        }
      }
    }
    认不出.push(`${名}:${sf.getLineAndCharacterOfPosition(e.getStart(sf)).line + 1} ${e.getText(sf)}`);
  };
  const 看 = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      const 调 = n.expression.getText(sf);
      if ((调 === "stub" || 调 === "桩") && n.arguments[0]) 收(n.arguments[0]);
      if (调.endsWith(".onResolve")) {
        const o = n.arguments[0];
        const p = o && ts.isObjectLiteralExpression(o) ? o.properties.find((x) => x.name?.getText(sf) === "filter") : undefined;
        if (p && ts.isPropertyAssignment(p)) 收(p.initializer);
        else {
          // { filter } 简写只许出现在 stub / 桩 自己的定义里
          let d: ts.Node = n;
          while (d && !ts.isVariableDeclaration(d)) d = d.parent;
          if (循环(n, "filter")) 成对 = true;
          else if (!d || !["stub", "桩"].includes((d as ts.VariableDeclaration).name.getText(sf))) 认不出.push(`${名} ${n.getText(sf).slice(0, 80)}`);
        }
      }
    }
    ts.forEachChild(n, 看);
  };
  看(sf);
  // for (const [filter, code] of 清单) b.onResolve({ filter }, …)：收这份里 [正则, 桩] 对子的正则
  const 收对子 = (n: ts.Node) => {
    if (ts.isArrayLiteralExpression(n) && n.elements.length === 2 && ts.isRegularExpressionLiteral(n.elements[0])) 正则.push(n.elements[0].text);
    ts.forEachChild(n, 收对子);
  };
  if (成对) 收对子(sf);
  return { 正则, 认不出 };
}

const 式 = {
  抽屉: String.raw`/follow-ups\/plans\/PlansDrawer$/`,
  选客户: String.raw`/^\.\/CustomerPick$/`,
  放弃: String.raw`/^\.\/giveup-actions$/`,
  飞书卡: String.raw`/^\.\.?\/FeishuConnectCard$/`,
  飞书推送: String.raw`/^\.\.?\/FeishuPushSwitch$/`,
};

/** 有意留着的挂空：[文件, 正则, 理由]。名单里的不再挂空也会红 */
const 存量 = "底上就挂空，本单没改到";
const 另有人在改 = "另一单在改这份，合进来后删行";
const 名单: [string, string, string][] = [
  ["ent-batch-pool-return-confirm.ui.test.ts", 式.选客户, 存量],
  ["ent-batch-pool-return-confirm.ui.test.ts", 式.抽屉, 存量],
  ["ent-bulk-transfer-xpage.ui.test.ts", 式.选客户, 存量],
  ["ent-bulk-transfer-xpage.ui.test.ts", 式.抽屉, 存量],
  ["ent-channel-two-level.ui.test.ts", 式.选客户, 存量],
  ["ent-channel-two-level.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-batch-auto.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-batch-auto.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-list-columns.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-list-columns.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-list-confirm.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-list-confirm.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-list-owner-country.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-list-owner-country.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-list-phone-state.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-list-phone-state.ui.test.ts", 式.抽屉, 存量],
  ["ent-cust-pool-hidden-link.ui.test.ts", 式.选客户, 存量],
  ["ent-cust-pool-hidden-link.ui.test.ts", 式.抽屉, 存量],
  ["ent-customer-scope-filter.ui.test.ts", 式.选客户, 存量],
  ["ent-customer-scope-filter.ui.test.ts", 式.抽屉, 存量],
  ["ent-customer-sort-headers.ui.test.ts", 式.选客户, 存量],
  ["ent-customer-sort-headers.ui.test.ts", 式.抽屉, 存量],
  ["ent-customer-source-col.ui.test.ts", 式.选客户, 存量],
  ["ent-customer-source-col.ui.test.ts", 式.抽屉, 存量],
  ["ent-customer-title.ui.test.ts", 式.选客户, 存量],
  ["ent-customer-title.ui.test.ts", 式.抽屉, 存量],
  ["ent-design-la-layout.ui.test.ts", 式.选客户, 存量],
  ["ent-design-la-layout.ui.test.ts", 式.抽屉, 存量],
  ["ent-design-lb-board-filter.ui.test.ts", 式.选客户, 存量],
  ["ent-design-lb-board-filter.ui.test.ts", 式.抽屉, 存量],
  ["ent-design-lb-layout.ui.test.ts", 式.选客户, 存量],
  ["ent-design-lb-layout.ui.test.ts", 式.抽屉, 存量],
  ["ent-export-picked.ui.test.ts", 式.选客户, 存量],
  ["ent-export-picked.ui.test.ts", 式.抽屉, 存量],
  ["ent-follow-rec-form.ui.test.ts", 式.选客户, 另有人在改],
  ["ent-followup-errors-1215a25.ui.test.ts", 式.选客户, 存量],
  ["ent-followup-project.ui.test.ts", 式.选客户, 存量],
  ["ent-import-export-perm.ui.test.ts", 式.选客户, 存量],
  ["ent-import-export-perm.ui.test.ts", 式.抽屉, 存量],
  ["ent-lead-giveup.ui.test.ts", 式.飞书卡, 另有人在改],
  ["ent-lead-giveup.ui.test.ts", 式.飞书推送, 另有人在改],
  ["ent-lead-giveup.ui.test.ts", 式.放弃, 另有人在改],
  ["ent-line-readonly-transfer.ui.test.ts", 式.选客户, 存量],
  ["ent-line-readonly-transfer.ui.test.ts", 式.抽屉, 存量],
  ["ent-mobile-batch-transfer.ui.test.ts", 式.选客户, 存量],
  ["ent-mobile-batch-transfer.ui.test.ts", 式.抽屉, 存量],
  ["ent-no-reach-form.ui.test.ts", 式.选客户, 存量],
  ["ent-page-head-mobile.ui.test.ts", 式.选客户, 存量],
  ["ent-page-head-mobile.ui.test.ts", 式.抽屉, 存量],
  ["ent-pool-claim-hint.ui.test.ts", 式.选客户, 存量],
  ["ent-pool-claim-hint.ui.test.ts", 式.抽屉, 存量],
  ["ent-pool-return-button.ui.test.ts", 式.选客户, 存量],
  ["ent-pool-return-button.ui.test.ts", 式.抽屉, 存量],
  ["ent-repeat-dup-entry.ui.test.ts", 式.选客户, 存量],
  ["ent-repeat-dup-entry.ui.test.ts", 式.抽屉, 存量],
  ["ent-wa-need-phone.ui.test.ts", 式.选客户, 存量],
  ["followup-date.ui.test.ts", 式.选客户, 存量],
  ["followup-form-reset.ui.test.ts", 式.选客户, 存量],
  ["form-recovery.ui.test.ts", 式.选客户, 存量],
  ["stale-submit.ui.test.ts", 式.放弃, 存量],
  ["trade-basics.ui.test.ts", 式.选客户, 存量],
  ["ui-1208k1-view-switch.ui.test.ts", 式.选客户, 存量],
  ["ui-1208k1-view-switch.ui.test.ts", 式.抽屉, 存量],
  ["ui-1226-kantu-si4.ui.test.ts", 式.放弃, 存量],
  ["ui22-measure.ui.test.ts", 式.选客户, 存量],
  ["ui22-measure.ui.test.ts", 式.抽屉, 存量],
  ["ui25-measure.ui.test.ts", 式.选客户, 存量],
  ["ui25-measure.ui.test.ts", 式.抽屉, 存量],
];
const 名单上限 = 68;

const 用例 = fs.readdirSync(__dirname).filter((n) => n.endsWith(".ui.test.ts"));
const 结果 = 用例.map((n) => ({ 名: n, ...取正则(n, fs.readFileSync(path.join(__dirname, n), "utf8")) }));
const 全部 = 结果.flatMap((r) => r.正则.map((正则) => [r.名, 正则] as const));
const 挂空 = [...new Set(全部.filter(([, x]) => !配得上(转正则(x))).map(([f, x]) => `${f} ${x}`))];
const 名单键 = 名单.map(([f, x]) => `${f} ${x}`);

it("扫得到东西（扫到 0 就是扫法坏了）", () => {
  expect(导入串.length).toBeGreaterThan(1000);
  expect(全部.length).toBeGreaterThan(1000);
  expect(结果.flatMap((r) => r.认不出)).toEqual([]);
});

it("没有名单外的挂空过滤正则", () => {
  expect(挂空.filter((k) => !名单键.includes(k))).toEqual([]);
});

it("名单里的都还挂空（修好了就删行），条数只许减，都写了理由", () => {
  expect(名单键.filter((k) => !挂空.includes(k))).toEqual([]);
  expect(名单.length).toBeLessThanOrEqual(名单上限);
  expect(名单.filter(([, , 理由]) => !理由.trim())).toEqual([]);
});

it("helpers 里给用例打桩用的正则也不挂空", () => {
  expect([客户项目动作, ...项目移交桩.map(([r]) => r)].filter((r) => !配得上(r))).toEqual([]);
});

it("塞一条挂空的正则认得出来", () => {
  const { 正则 } = 取正则("x.ui.test.ts", String.raw`stub(/^\.\/no-such-actions$/, ""); for (const f of [/\/gone-file$/]) stub(f, "");`);
  expect(正则).toHaveLength(2);
  expect(正则.filter((x) => !配得上(转正则(x)))).toEqual(正则);
});
