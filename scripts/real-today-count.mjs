// 数测试文件里「真实今天」的写法：new Date() / Date.now() / dayjs() 按次数数；文件里注入过时钟也照数（整份放行会漏掉同文件里新增的真今天）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const 根 = resolve(new URL("..", import.meta.url).pathname);
const 真今天 = /new Date\(\)|Date\.now\(\)|\bdayjs\(\)/g;
export function 数(内容) {
  return (内容.match(真今天) ?? []).length;
}
export function 统计() {
  const 文件们 = execFileSync("git", ["ls-files", "-z", "tests", "e2e", "e2e-ent"], { cwd: 根, encoding: "utf8", maxBuffer: 64e6 })
    .split("\0").filter((f) => /\.(test|spec)\.tsx?$/.test(f));
  const 表 = {};
  for (const f of 文件们) {
    let n = 0; try { n = 数(readFileSync(resolve(根, f), "utf8")); } catch { continue; }
    if (n) 表[f] = n;
  }
  return 表;
}
