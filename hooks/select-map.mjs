/**
 * 推送前选测映射（12-05，二阶段 0a.2）：按改动路径给出要「额外加跑」的用例。
 *
 *   printf '%s\n' <改动路径…> | node hooks/select-map.mjs
 *   标准输出：要加跑的用例文件，一行一个（去重、只留存在的）；
 *   标准错误：一行「命中 N 条规则，其余 M 个路径没命中（照旧走原分档）」，只说明用，不拦。
 * 映射表：hooks/select-map.txt。只加不减：没命中的路径不会少跑任何东西。
 * 出错（表读不了、正则坏了）退出码非 0，钩子里按「读不出就多跑」处理。
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const 表 = fs.readFileSync(path.join(root, "hooks/select-map.txt"), "utf8")
  .split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"))
  .map((l) => { const [左, 右] = l.split("\t"); return { 左: 左.trim(), 右: (右 ?? "").trim().split(/\s+/).filter(Boolean) }; });
const 集合 = new Map(表.filter((r) => r.左.startsWith("@")).map((r) => [r.左, r.右]));
const 规则 = 表.filter((r) => !r.左.startsWith("@")).map((r) => ({ re: new RegExp(r.左), 右: r.右 }));

const 全部用例 = [];
(function 走(d) {
  for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    const p = `${d}/${e.name}`;
    if (e.isDirectory()) 走(p);
    else if (/\.test\.tsx?$/.test(e.name)) 全部用例.push(p);
  }
})("tests");

const glob转正则 = (g) => new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "$");
const 展开 = (项, 深 = 0) => {
  if (项.startsWith("@")) {
    if (深 > 3) throw new Error(`映射循环：${项}`);
    if (!集合.has(项)) throw new Error(`映射里没有集合 ${项}`);
    return 集合.get(项).flatMap((x) => 展开(x, 深 + 1));
  }
  const re = glob转正则(项);
  return 全部用例.filter((f) => re.test(f));
};

const 输入 = fs.readFileSync(0, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
const 选 = new Set();
let 没命中 = 0;
for (const f of 输入) {
  const 中 = 规则.filter((r) => r.re.test(f));
  if (!中.length) { 没命中++; continue; }
  for (const r of 中) for (const 项 of r.右) for (const t of 展开(项)) 选.add(t);
}
console.error(`选测映射：${输入.length - 没命中} 个路径命中规则，${没命中} 个没命中（照旧走原分档）`);
process.stdout.write([...选].sort().join("\n") + (选.size ? "\n" : ""));
