/** css-import-page-only 守门的扫描函数（独立出来，方便给守门自身写正反例）。 */

/** 去掉注释，保留换行（行号不变）；字符串里的 // 不处理——够用，误报会在白名单理由里体现。 */
export function 去注释(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (_m, p1: string) => p1);
}

const 样式后缀 = String.raw`\.(?:css|scss|sass|less)(?:[?#][^"'\`]*)?`;
const 路径 = String.raw`["'\`][^"'\`\n]*${样式后缀}["'\`]`;

/** 各种写法：import "x.css" / import x from "x.css?inline" / import {a} from / export * from / import("x.css") / require("x.css") */
const 规则: RegExp[] = [
  new RegExp(String.raw`(?:^|[;{}\s])import\s*${路径}`, "g"),
  new RegExp(String.raw`(?:^|[;{}\s])(?:import|export)\s+[^;"'\`]*?\bfrom\s*${路径}`, "g"),
  new RegExp(String.raw`\bimport\s*\(\s*${路径}`, "g"),
  new RegExp(String.raw`\brequire\s*\(\s*${路径}`, "g"),
];

/** 返回引用样式文件的行号（1 起，去重升序）。 */
export function 找样式导入行(src: string): number[] {
  const 干净 = 去注释(src);
  const 行 = new Set<number>();
  for (const re of 规则) {
    re.lastIndex = 0;
    for (let m = re.exec(干净); m; m = re.exec(干净)) {
      const 偏移 = m.index + (/^[;{}\s]/.test(m[0]) ? m[0].search(/\S|$/) : 0);
      // 命中串可能以空白 / 换行开头，行号取第一个非空白字符所在行
      const 起 = m.index + (m[0].length - m[0].replace(/^[;{}\s]+/, "").length);
      行.add(干净.slice(0, Math.max(起, 偏移)).split("\n").length);
    }
  }
  return [...行].sort((a, b) => a - b);
}

/** page / layout 的 .tsx 允许引样式。 */
export function 是页面入口(rel: string): boolean {
  return /(^|\/)(page|layout)\.tsx$/.test(rel);
}
