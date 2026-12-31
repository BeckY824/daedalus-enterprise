/**
 * 管业务设置那一页现在叫「业务基础」：给人看的句子里不能再指去「→ 业务配置」（T-1793）。
 * 只看字符串和 JSX 文字，代码注释不算。
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const 旧指路 = /[→›]\s*业务配置/;

function 句子们(文件: string): string[] {
  const 源 = ts.createSourceFile(文件, readFileSync(文件, "utf8"), ts.ScriptTarget.Latest, true);
  const 出: string[] = [];
  const 走 = (n: ts.Node) => {
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) 出.push(n.text);
    ts.forEachChild(n, 走);
  };
  走(源);
  return 出;
}

it("src 里给人看的句子不再出现「→ 业务配置」", () => {
  const 根 = path.resolve(__dirname, "../src");
  const 文件们 = (readdirSync(根, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("generated"));
  const 中 = 文件们.filter((f) => 句子们(path.join(根, f)).some((s) => 旧指路.test(s)));
  expect(中).toEqual([]);
});
