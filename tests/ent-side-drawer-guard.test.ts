// 依据：用户 12-26「目前右侧的弹窗设计都要保持一致。不要方框形」
/** 右侧抽屉只许走 components/kit/SideDrawer：别处的 antd Drawer 必须写明 placement="left" 或 "bottom"（不写默认就是右边） */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

/** 返回从右侧出来的 antd Drawer 所在行号（改名引入的也认） */
function 右抽屉(文件名: string, 源: string): number[] {
  const sf = ts.createSourceFile(文件名, 源, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const 名 = new Set<string>(); const 行: number[] = [];
  const 走 = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && /^antd(\/(es|lib)\/drawer)?$/.test((n.moduleSpecifier as ts.StringLiteral).text)) {
      const c = n.importClause;
      if (c?.name && (n.moduleSpecifier as ts.StringLiteral).text !== "antd") 名.add(c.name.text);
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) if ((e.propertyName ?? e.name).text === "Drawer") 名.add(e.name.text);
    }
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && 名.has(n.tagName.getText(sf))) {
      const 左或底 = n.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "placement" && /^["'](left|bottom)["']$/.test(p.initializer?.getText(sf) ?? ""));
      if (!左或底) 行.push(sf.getLineAndCharacterOfPosition(n.getStart()).line + 1);
    }
    ts.forEachChild(n, 走);
  };
  走(sf);
  return 行;
}

const 全部 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? 全部(p) : /\.tsx$/.test(e.name) ? [p] : [];
});

it("探针：没写 placement、写 right、改名引入都认得出；左和底放行", () => {
  expect(右抽屉("a.tsx", `import { Drawer } from "antd"; const a = <Drawer open />;`)).toHaveLength(1);
  expect(右抽屉("a.tsx", `import { Drawer as D } from "antd"; const a = <D placement="right">x</D>;`)).toHaveLength(1);
  expect(右抽屉("a.tsx", `import { Drawer } from "antd"; const a = <><Drawer placement="left" /><Drawer placement="bottom" /></>;`)).toEqual([]);
});

it("src 里除 kit 外没有从右侧出来的 antd Drawer", () => {
  const kit = path.join("src", "components", "kit") + path.sep;
  const 漏 = 全部("src").filter((f) => !f.startsWith(kit)).flatMap((f) => 右抽屉(f, fs.readFileSync(f, "utf8")).map((l) => `${f}:${l}`));
  expect(漏).toEqual([]);
});
