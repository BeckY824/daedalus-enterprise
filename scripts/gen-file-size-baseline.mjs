// 生成/更新 tests/file-size-baseline.json：src 下（跳过 generated）.ts/.tsx 超过 600 行的文件 → 当前行数。
// 用法：node scripts/gen-file-size-baseline.mjs          重新生成（只在行数下降后用；不要用它把基线调大）
//       node scripts/gen-file-size-baseline.mjs --check  只打印会变的差异
import fs from "node:fs";
import path from "node:path";
const CAP = 600;
const root = path.resolve(import.meta.dirname, "..");
function walk(d, out = []) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    if (fs.statSync(p).isDirectory()) { if (n !== "generated") walk(p, out); }
    else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}
const res = {};
for (const f of walk(path.join(root, "src")).sort()) {
  const s = fs.readFileSync(f, "utf8");
  const n = s.split("\n").length - (s.endsWith("\n") ? 1 : 0);
  if (n > CAP) res[path.relative(root, f).split(path.sep).join("/")] = n;
}
const out = path.join(root, "tests/file-size-baseline.json");
const text = JSON.stringify(res, null, 2) + "\n";
if (process.argv.includes("--check")) {
  const old = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
  console.log(old === text ? "基线无变化" : "基线会变化，去掉 --check 重新生成");
} else {
  fs.writeFileSync(out, text);
  console.log(`写入 ${Object.keys(res).length} 个文件 → tests/file-size-baseline.json`);
}
