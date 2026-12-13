// 收紧 tests/file-size-baseline.json（棘轮只减不增）。判定口径：src 下（跳过 generated）.ts/.tsx，
// 基线内的文件不许超过基线值，基线外的所有文件 ≤600 行。
// 用法：node scripts/gen-file-size-baseline.mjs                      收紧：已有条目写 min(旧值, 现值)，降到 ≤600 或文件不存在的删掉；不新增条目
//       node scripts/gen-file-size-baseline.mjs --check              只打印会变的差异
//       node scripts/gen-file-size-baseline.mjs --rename 旧路径 新路径   改名：旧文件必须已不存在（真 git mv 过）、新文件存在；值取 min(旧值, 新文件行数)，新文件 ≤600 就删键
//       node scripts/gen-file-size-baseline.mjs --rebuild                合并 main 后按现值整体重算（所有 >600 行的文件记现值；仅跟 main 对齐时用）
//       --root <目录>                                                 指向别的仓库根（测试用）
// 发现超旧值的文件、或基线外 >600 的文件：打印出来并 exit 1，不会改基线。先拆，或在 PR 里说明理由后手改 JSON。
import fs from "node:fs";
import path from "node:path";
const CAP = 600;
const args = process.argv.slice(2);
const ri = args.indexOf("--root");
const root = ri >= 0 ? path.resolve(args[ri + 1]) : path.resolve(import.meta.dirname, "..");
const out = path.join(root, "tests/file-size-baseline.json");
const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
const save = (obj) => {
  const sorted = Object.fromEntries(Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  fs.writeFileSync(out, JSON.stringify(sorted, null, 2) + "\n");
};

const mi = args.indexOf("--rename");
if (mi >= 0) {
  const [from, to] = [args[mi + 1], args[mi + 2]];
  if (!from || !to || !(from in old) || to in old) {
    console.error("用法：--rename 旧路径 新路径（旧路径要在基线里，新路径不能已在基线里）");
    process.exit(1);
  }
  const lines = (rel) => {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) return undefined;
    const t = fs.readFileSync(f, "utf8");
    return t.split("\n").length - (t.endsWith("\n") ? 1 : 0);
  };
  const oldNow = lines(from), newNow = lines(to);
  if (oldNow !== undefined) {
    console.error(`旧路径 ${from} 仍存在（${oldNow} 行），不是改名；先 git mv 完再跑，基线未改。`);
    process.exit(1);
  }
  if (newNow === undefined) {
    console.error(`新路径 ${to} 不存在，基线未改。`);
    process.exit(1);
  }
  const next = { ...old };
  delete next[from];
  const val = Math.min(old[from], newNow);
  if (newNow > CAP) next[to] = val;
  save(next);
  console.log(newNow > CAP ? `基线键改名：${from} → ${to}（值 ${val}）` : `基线键 ${from} 已移除（${to} 现 ${newNow} 行 ≤${CAP}）`);
  process.exit(0);
}

function walk(d, o = []) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    if (fs.statSync(p).isDirectory()) { if (n !== "generated") walk(p, o); }
    else if (/\.tsx?$/.test(n)) o.push(p);
  }
  return o;
}
const now = {};
for (const f of walk(path.join(root, "src"))) {
  const s = fs.readFileSync(f, "utf8");
  now[path.relative(root, f).split(path.sep).join("/")] = s.split("\n").length - (s.endsWith("\n") ? 1 : 0);
}
if (args.includes("--rebuild")) {
  // 合并 main 后重新记账：基线 = 当前所有 >600 行文件的现值（只在跟 main 对齐时用，PR 里要写明）
  const all = {};
  for (const [f, n] of Object.entries(now)) if (n > CAP) all[f] = n;
  save(all);
  console.log(`重算 ${Object.keys(all).length} 个文件 → tests/file-size-baseline.json`);
  process.exit(0);
}
const bad = [];
const next = {};
for (const [f, n] of Object.entries(old)) {
  const cur = now[f];
  if (cur === undefined || cur <= CAP) continue; // 已删或降到 ≤600：移除
  if (cur > n) bad.push(`${f}: ${cur} > 基线 ${n}`);
  next[f] = Math.min(n, cur);
}
for (const [f, n] of Object.entries(now)) if (n > CAP && !(f in old)) bad.push(`${f}: ${n} 行，不在基线里`);
if (bad.length) {
  console.error(bad.join("\n"));
  console.error("以上文件变长或超 600 行：先拆，或在 PR 里说明理由后手改 JSON（脚本不会把基线调大、也不新增条目）。若是改名，用 --rename 旧 新。");
  process.exit(1);
}
const before = JSON.stringify(Object.fromEntries(Object.entries(old).sort(([a], [b]) => (a < b ? -1 : 1))));
const after = JSON.stringify(Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1))));
if (args.includes("--check")) {
  console.log(before === after ? "基线无变化" : "基线会收紧，去掉 --check 重新生成");
} else {
  save(next);
  console.log(`写入 ${Object.keys(next).length} 个文件 → tests/file-size-baseline.json`);
}
