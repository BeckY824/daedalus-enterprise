#!/usr/bin/env node
/**
 * 单测全套分片（按实测耗时均分，取代 vitest 自带的 --shard：它按文件哈希切，不看耗时，8 片从 394 秒到 1008 秒不等）。
 *
 *   node scripts/ci/unit-shards.mjs <第几片> <共几片>     # 打出这片要跑的文件，空格分隔
 *   node scripts/ci/unit-shards.mjs --lanes <路数> <文件…>  # 一片里的文件按耗时分成几路，每行一路（unit-lanes.sh 路数不是 2 时用）
 *
 * 做法：tests 下全部 *.test.ts，按 scripts/ci/unit-timing.json 的秒数从大到小，依次放进当前最空的一片（LPT）；界面用例和其他用例分开均分。
 * 每个文件另加固定的启动秒数（起进程、载入模块，不在逐文件实测里）；表里没有的新文件按同类中位数算（*.ui.test.ts 起浏览器，单独一类）；
 * 结果只看文件名和表，同样输入永远同样输出（每片各自算一遍，互相一致）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function 找用例(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) 找用例(p, out);
    else if (e.name.endsWith(".test.ts")) out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}

// 5 轮全套 50 片实测：（vitest 总秒数 − 逐文件秒数之和）/ 文件数，中位 2.0。两千多个文件合计 4600 多秒，不算进去会分偏
const 每文件启动秒 = 2;
const 是界面 = (f) => f.endsWith(".ui.test.ts");
function 中位数(值) {
  const 排 = [...值].sort((a, b) => a - b);
  return 排.length ? 排[Math.floor(排.length / 2)] : 1;
}

// 按耗时表给一个文件估秒数（含启动），返回排序后的文件和估法
function 按耗时排(文件们, 秒表) {
  const 登记 = Object.entries(秒表);
  const 界面中位 = 中位数(登记.filter(([f]) => 是界面(f)).map(([, 秒]) => 秒));
  const 其他中位 = 中位数(登记.filter(([f]) => !是界面(f)).map(([, 秒]) => 秒));
  const 权 = (f) => (秒表[f] ?? (是界面(f) ? 界面中位 : 其他中位)) + 每文件启动秒;
  return { 权, 排: [...文件们].sort((a, b) => 权(b) - 权(a) || (a < b ? -1 : 1)) };
}

/** 一片里分几路：不分界面 / 其他，按耗时从大到小依次放进当前最空的一路；空路不返回 */
export function 分路(文件们, 秒表, 路数) {
  const { 权, 排 } = 按耗时排(文件们, 秒表);
  const 路 = Array.from({ length: 路数 }, () => ({ 秒: 0, 文件: [] }));
  for (const f of 排) {
    const 最空 = 路.reduce((m, x) => (x.秒 < m.秒 ? x : m), 路[0]);
    最空.秒 += 权(f);
    最空.文件.push(f);
  }
  return 路.filter((x) => x.文件.length);
}

export function 分片(文件们, 秒表, 片数) {
  const { 权, 排 } = 按耗时排(文件们, 秒表);
  // 每片里界面用例和其他用例分两路并行跑（scripts/ci/unit-lanes.sh），所以两类各自均分，一片的耗时 = 慢的那一路
  const 片 = Array.from({ length: 片数 }, () => ({ 路: [0, 0], 文件: [] }));
  for (const f of 排) {
    const 类 = 是界面(f) ? 0 : 1;
    const 最空 = 片.reduce((m, x) => (x.路[类] < m.路[类] ? x : m), 片[0]);
    最空.路[类] += 权(f);
    最空.文件.push(f);
  }
  return 片.map((x) => ({ 秒: Math.max(...x.路), 路: x.路, 文件: x.文件.sort() }));
}

const 读秒表 = () => JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/ci/unit-timing.json"), "utf8")).秒;

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--lanes") {
  const k = Number(process.argv[3]);
  const 路 = 分路(process.argv.slice(4), 读秒表(), k);
  console.error(`分 ${k} 路，各路估 ${路.map((x) => Math.round(x.秒)).join(" / ")} 秒`);
  console.log(路.map((x) => x.文件.join(" ")).join("\n"));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = Number(process.argv[2]);
  const n = Number(process.argv[3]);
  if (!Number.isInteger(i) || !Number.isInteger(n) || i < 1 || i > n) {
    console.error("用法：node scripts/ci/unit-shards.mjs <第几片> <共几片>");
    process.exit(2);
  }
  const 表 = 读秒表();
  const r = 分片(找用例(path.join(ROOT, "tests")), 表, n);
  console.error(`片 ${i}/${n}：${r[i - 1].文件.length} 个文件，估 ${Math.round(r[i - 1].秒)} 秒（界面 / 其他两路 ${r[i - 1].路.map((x) => Math.round(x)).join(" / ")}；各片 ${r.map((x) => Math.round(x.秒)).join("/")}）`);
  console.log(r[i - 1].文件.join(" "));
}
