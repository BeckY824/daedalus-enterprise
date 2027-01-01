// 拨钟重跑的分片：node scripts/ci/clock-split.mjs <第几份 1 起> <共几份> <测试文件…>，打印这一份要跑的。
// 按登记过的耗时分：大的先放，每次放进眼下最短的那一份。原来按份数轮流分，慢的凑到一份要跑 73 分钟，被 60 分钟时限掐断（01-01 第四趟）。
// 界面和其他在一台机器上两路并行，所以两路各算各的，取长的那路当这一份的时长；没登记过的界面算 60 秒、其他算 8 秒（同 clock-chunks.sh）。
import { readFileSync } from "node:fs";

const [part, total, ...files] = process.argv.slice(2);
const 秒 = JSON.parse(readFileSync("scripts/ci/unit-timing.json", "utf8")).秒;
const 界面 = (f) => f.endsWith(".ui.test.ts");
const 耗时 = (f) => (typeof 秒[f] === "number" ? 秒[f] : 界面(f) ? 60 : 8) + 2;
const 份 = Array.from({ length: Number(total) }, () => ({ s: [0, 0], f: [] }));
for (const f of [...files].sort((a, b) => 耗时(b) - 耗时(a) || (a < b ? -1 : 1))) {
  const 路 = 界面(f) ? 0 : 1;
  const c = 份.reduce((m, x) => (x.s[路] < m.s[路] ? x : m));
  c.s[路] += 耗时(f);
  c.f.push(f);
}
console.log(份[Number(part) - 1].f.join(" "));
