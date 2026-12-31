/** 设置页签叫「AI 与录音点评」：src 里给人看的字不再出现旧名「AI 接入」（注释不算）。 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const 根 = join(process.cwd(), "src");

function 出现旧名的(文件: string): string[] {
  const sf = ts.createSourceFile(文件, readFileSync(join(根, 文件), "utf8"), ts.ScriptTarget.Latest, true);
  const 有: string[] = [];
  const 走 = (n: ts.Node) => {
    if ((ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) || ts.isJsxText(n)) && /AI\s*接入/.test(n.text)) {
      有.push(`${文件}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
    }
    ts.forEachChild(n, 走);
  };
  走(sf);
  return 有;
}

describe("AI 页签改名", () => {
  it("src 里用户看得见的字不再出现「AI 接入」", () => {
    const 文件们 = (readdirSync(根, { recursive: true }) as string[])
      // ai-tab-name.ts 里的旧名只拿来匹配搜索词
      .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("generated") && f !== join("lib", "ai-tab-name.ts"));
    expect(文件们.length).toBeGreaterThan(100);
    expect(文件们.flatMap(出现旧名的)).toEqual([]);
  });
});
