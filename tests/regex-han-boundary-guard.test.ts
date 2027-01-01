/**
 * 正则里汉字旁边不许用 \b：JS 的 \b 只认英文字母、数字、下划线，挨着汉字永远对不上，
 * 守卫写成这样就一直显示绿、什么也没拦（T-1751 查出四份）。要用 (?<![\p{L}\p{N}_])、(?![\p{L}\p{N}_]) 加 u 标志。
 * 认不出的写法（写新正则时自己留意）：{2} 这类次数、字符类和 \p{…} 挨着 \b、前瞻和命名组、变量拼进去的、\B。
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 汉 = "[\\u4e00-\\u9fff]";
// 第一段认正则字面量（一个反斜杠）和字符串拼的（两个）：汉字后、汉字前；第二段认括号里任一支带汉字、括号贴着 \b 的
const 界 = "\\\\{1,2}b";
const 挨着 = new RegExp(`${汉}[)\\]?+*]*${界}|${界}${汉}|${界}\\((?:\\?:)?(?:[^()|$]*\\|)*${汉}+(?:\\||\\))|(?:\\(|\\|)(?:\\?:)?${汉}+(?:\\|[^()$]*)?\\)${界}`);
const 注释行 = /^\s*(\/\/|\*|\/\*)/;

/** 不改的：文件 → 理由 */
const 不拦: Record<string, string> = {
  "src/lib/research/mock.ts": "测试用的假调研：只拿英文公司名做网址，汉字下一步整段换成横线，对不上也没影响",
  "tests/regex-han-boundary-guard.test.ts": "本守卫自己的样例",
};

const 坏行 = (源: string) => 源.split("\n").flatMap((l, i) => (!注释行.test(l) && 挨着.test(l) ? [i + 1] : []));

describe("正则里汉字旁边不许用 \\b", () => {
  it("认得出：后面、前面、夹在括号里都报；英文旁边的、注释里的不报", () => {
    expect(坏行("/function 恢复写\\b/")).toEqual([1]);
    expect(坏行("/\\b列\\.title/")).toEqual([1]);
    expect(坏行("/(question|问句)\\b/")).toEqual([1]);
    expect(坏行("/\\b(c|col|列)\\.title\\b/")).toEqual([1]);
    expect(坏行("/\\b(?:向导接着建|只建客户接着建)\\(/")).toEqual([1]);
    expect(坏行('"恢复写\\\\b"')).toEqual([1]);
    expect(坏行("/(问句|q)\\b/")).toEqual([1]);
    expect(坏行("/问+\\b/")).toEqual([1]);
    expect(坏行("/\\bfoo\\b.*提示/\n// 恢复写\\b 不行")).toEqual([]);
  });

  it("全仓没有", () => {
    const 文件们 = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "src", "tests", "scripts"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\n").filter((f) => /\.(ts|tsx|mjs|cjs|js)$/.test(f));
    expect(文件们.length).toBeGreaterThan(1000);
    const 坏 = 文件们.filter((f) => !(f in 不拦)).flatMap((f) => 坏行(readFileSync(f, "utf8")).map((n) => `${f}:${n}`));
    expect(坏).toEqual([]);
  });
});
