/**
 * 界面用例里 esbuild 打桩的过滤正则必须至少配得上 src 里一个真实导入写法（T-1798 / T-1751）。
 * 动作文件搬家、相对路径改成 @/ 之后，旧正则一条都配不上，桩就悄悄失效：打进去的是真文件或自动空桩，用例设的返回值没人读。
 *
 * 认的写法：stub(正则, …)、桩(正则, …)、onResolve({ filter: 正则 })、for (const [filter, …] of 对子清单)；正则可以是字面量、for-of 数组里的字面量、
 * `new RegExp(模板)` 套字符串数组，或 helpers/action-stubs 的 客户项目动作 / 项目移交桩。别的写法直接红。
 * 名单「存量」只许减：修好一条删一行，上限同步调小。
 *
 * 上面那条按整个 src 的写法判，别的页面有同名写法（./actions）就算过；所以另按每份用例实际走到的引用核一遍（helpers/stub-walk）：
 * 桩里手写的导出名落在一个没接住的 "use server" 文件上就红。只挂空、名字不重合的不拦。
 * 同一遍走图还核「桩少导出」（T-1900）：接住的引用要的名字桩里得有，缺就报，否则打包失败；认法见 helpers/stub-walk。
 */
import { expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { 客户项目动作, 项目移交桩 } from "./helpers/action-stubs";
import { 核用例 } from "./helpers/stub-walk";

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

/** 有意留着的挂空：[文件, 正则, 理由]。名单里的不再挂空也会红 */
const 名单: [string, string, string][] = [];
const 名单上限 = 0;

// 项目详情 4 份用例的桩放在公用文件里，一起扫
const 用例 = [...fs.readdirSync(__dirname).filter((n) => n.endsWith(".ui.test.ts")), "helpers/project-detail-page.ts"];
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

const 整份跳过上限 = 1;
const 看不透上限 = 46;

it("每份打包用例里，桩的导出名没有落到没接住的 \"use server\" 文件上", () => {
  // stub-*.test.ts 是守卫自己，里面的桩是样本
  const 跳过: string[] = [];
  const 结 = fs
    .readdirSync(__dirname)
    .filter((n) => /\.test\.tsx?$/.test(n) && !n.startsWith("stub-"))
    .map((n) => [n, 核用例(path.join(__dirname, n), undefined, 跳过)] as const);
  const 核过 = 结.flatMap(([, r]) => r ?? []);
  expect(核过.length).toBeGreaterThan(400);
  expect(核过.flatMap((r) => r.认不出)).toEqual([]);
  // 无名 = 这份等于没按名字核
  expect(结.filter(([, r]) => r?.无名).map(([n]) => n)).toEqual([]);
  expect(核过.flatMap((r) => r.对不上.map((x) => `${x.位} ${x.名.join(",")} -> ${x.写法.join(",")}（${x.文件}）`))).toEqual([]);
  expect(核过.flatMap((r) => r.缺名)).toEqual([]);
  // 只减不增：变少了把数字跟着调小
  expect(跳过.length, `整份跳过：${跳过.join()}`).toBeLessThanOrEqual(整份跳过上限);
  const 看不透 = 核过.flatMap((r) => r.看不透);
  expect(看不透.length, `看不透：${看不透.join()}`).toBeLessThanOrEqual(看不透上限);
}, 120_000);

it("塞一份接错地方的桩认得出来，接对了不报", () => {
  const 样 = (正则: string) =>
    核用例(
      path.join(__dirname, "x-ui.test.ts"),
      `import { build } from "esbuild"; stub(${正则}, "export const saveChannel=1;"); const 入 = 'import "@/packs/channels/ui/actions"; createRoot';`,
    )!.对不上.flatMap((x) => x.名);
  expect(样(String.raw`/^\.\/actions$/`)).toEqual(["saveChannel"]);
  expect(样(String.raw`/channels\/ui\/actions$/`)).toEqual([]);
});

it("别处有同名 const，循环里的桩照样认得出", () => {
  const 出 = 核用例(
    path.join(__dirname, "x-ui.test.ts"),
    `import { build } from "esbuild"; for (const [r, 文] of [[/^\\.\\/actions$/, "export const saveChannel=1;"]]) stub(r, 文); const r = await h(); const 入 = 'import "@/packs/channels/ui/actions"; createRoot';`,
  )!.对不上.flatMap((x) => x.名);
  expect(出).toEqual(["saveChannel"]);
});

it("返回值写在 onLoad contents 里的桩接错地方认得出来，接对了不报", () => {
  const 样 = (正则: string) =>
    核用例(
      path.join(__dirname, "x-ui.test.ts"),
      `import { build } from "esbuild"; const p={setup(b){ b.onResolve({filter:${正则}},a=>({path:a.path,namespace:"f"})); b.onLoad({filter:/.*/,namespace:"f"},()=>({contents:"export const saveChannel=1;"})); }}; const 入 = 'import "@/packs/channels/ui/actions"; createRoot';`,
    )!;
  expect(样(String.raw`/^\.\/actions$/`).对不上.flatMap((x) => x.名)).toEqual(["saveChannel"]);
  expect(样(String.raw`/channels\/ui\/actions$/`)).toMatchObject({ 对不上: [], 认不出: [], 无名: false });
});

it("认不出的桩写法报得出来", () => {
  const r = 核用例(path.join(__dirname, "x-ui.test.ts"), `import { build } from "esbuild"; stub(造正则(), ""); const 入 = 'import "@/packs/channels/ui/actions"; createRoot';`)!;
  expect(r.认不出).toHaveLength(1);
});

it("桩缺名报得出来，补齐、看不透的不报，两条都接得住认第一条", () => {
  const 样 = (桩们: string) =>
    核用例(
      path.join(__dirname, "x-ui.test.ts"),
      `import { build } from "esbuild"; ${桩们} const 入 = 'import "@/packs/channels/ui/ChannelsView"; createRoot';`,
    )!.缺名.filter((x) => x.includes("next/navigation"));
  const 接 = (内容: string) => `stub(/^next\\/navigation$/, ${内容});`;
  expect(样(接(`"export const 无关=1;"`))[0]).toMatch(/^x-ui\.test\.ts：next\/navigation（桩在 .+）：缺 .*useRouter/);
  expect(样(接(`"export const useRouter=1,useSearchParams=1,usePathname=1,useParams=1,redirect=1,notFound=1;"`))).toEqual([]);
  for (const 透 of [`"module.exports=new Proxy({},{get:()=>1});"`, `"export * from 'x';"`, `""`, "造()"]) expect(样(接(透))).toEqual([]);
  expect(样(接(`"module.exports={};"`) + 接(`"export const 无关=1;"`))).toEqual([]);
  // 两套插件分不清哪个包用哪条桩：接得住的全都缺才报，有一条带着这个名或看不透就不报
  const 两套 = " const a={setup(b){}}, c={setup(b){}};";
  const 全名 = `"export const useRouter=1,useSearchParams=1,usePathname=1,useParams=1,redirect=1,notFound=1;"`;
  expect(样(接(`"export const 无关=1;"`) + 两套)[0]).toMatch(/缺 .*useRouter/);
  expect(样(接(`"export const 无关=1;"`) + 接(`"export const 别的=1;"`) + 两套)[0]).toMatch(/缺 .*useRouter/);
  expect(样(接(`"export const 无关=1;"`) + 接(全名) + 两套)).toEqual([]);
  expect(样(接(`"export const 无关=1;"`) + 接("造()") + 两套)).toEqual([]);
  // 两套里只有一套接得住：另一套走真文件，不报
  expect(样(`const a={setup(b){ ${接(`"export const 无关=1;"`)} }}, c={setup(b){}};`)).toEqual([]);
  expect(样(`const a={setup(b){ ${接(`"export const 无关=1;"`)} }}, c={setup(b){ ${接(`"export const 别的=1;"`)} }};`)[0]).toMatch(/缺 .*useRouter/);
});

it("pluginData 里直接写的字面量、补全动作桩(…) 认得出缺名，传变量的看不透", () => {
  const 样 = (数据: string) =>
    核用例(
      path.join(__dirname, "x-ui.test.ts"),
      `import { build } from "esbuild"; const p={setup(b){ b.onResolve({filter:/^next\\/navigation$/},a=>({path:a.path,namespace:"f",pluginData:${数据}})); b.onLoad({filter:/.*/,namespace:"f"},a=>({contents:a.pluginData as string})); }}; const 入 = 'import "@/packs/channels/ui/ChannelsView"; createRoot';`,
    )!;
  for (const 写 of [`"export const 无关=1;"`, `补全动作桩("src/actions/merge-actions.ts", "")`]) {
    expect(样(写).缺名.join()).toMatch(/next\/navigation（桩在 .+缺 .*useRouter/);
  }
  expect(样("造()")).toMatchObject({ 缺名: [], 看不透: [expect.any(String)] });
});

it("注释里的 setup 不算一套插件", () => {
  const 出 = 核用例(
    path.join(__dirname, "x-ui.test.ts"),
    `import { build } from "esbuild"; /* const c={setup(b){}}; */ // setup(b)
    const a={setup(b){ stub(/^next\\/navigation$/, "export const 无关=1;"); }}; const 入 = 'import "@/packs/channels/ui/ChannelsView"; createRoot';`,
  )!;
  expect(出.缺名.join()).toMatch(/缺 .*useRouter/);
});

it("有桩取不出入口的记进「跳过」，看不透的记进条数", () => {
  const 跳过: string[] = [];
  const 样 = (打包: string) => 核用例(path.join(__dirname, "x-ui.test.ts"), `import { build } from "esbuild"; stub(/^next\\/navigation$/, 造()); ${打包}`, 跳过);
  expect(样('const e = path.resolve("src/packs/channels/ui/ChannelsView.tsx"); build({ entryPoints: [e] });')).toBeNull();
  expect(跳过).toEqual(["x-ui.test.ts"]);
  expect(样(`const 入 = 'import "@/packs/channels/ui/ChannelsView"; createRoot';`)!.看不透).toHaveLength(1);
  expect(跳过).toHaveLength(1);
});

it("读源码做断言的路径不当入口，entryPoints 里的才算", () => {
  const 样 = (打包: string) =>
    核用例(path.join(__dirname, "x-ui.test.ts"), `import { build } from "esbuild"; stub(/^无$/, ""); ${打包}`)?.缺名 ?? null;
  const 文件 = 'path.resolve("src/packs/channels/ui/ChannelsView.tsx")';
  expect(样(`readFileSync(${文件}, "utf8");`)).toBeNull();
  expect(样(`build({ entryPoints: [${文件}] });`)).toEqual([]);
});

it("模板开头是变量紧接 export 的桩、项目移交桩调用处手写的名字都取得到", () => {
  const 样 = (桩们: string) =>
    核用例(path.join(__dirname, "x-ui.test.ts"), `import { build } from "esbuild"; ${桩们} const 入 = 'import "@/packs/channels/ui/actions"; createRoot';`)!.对不上.flatMap((x) => x.名);
  expect(样('const rec="const f=1;"; stub(/^\\.\\/actions$/, `${rec}export const saveChannel=f;`);')).toEqual(["saveChannel"]);
  expect(样('for (const [r, 文] of 项目移交桩) stub(r, 补全动作桩(文, "export const saveChannel=1;"));')).toContain("saveChannel");
});
