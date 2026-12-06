#!/usr/bin/env node
/**
 * 总表规则骨架生成器（B2-12a）。
 *
 * 读「历史欠账基线」里的规则 ID（去掉「无需代码测试」名单、去掉 tests 里已有真用例的），按前缀分文件，
 * 每个 ID 生成一条 `it.todo("<ID>")`（只写规则 ID，不带主题键：主题键可能含真实人名，不进仓库），写到 tests/skeleton/<前缀>.skeleton.test.ts。
 * 骨架只是排队清单：mech_check 不把 tests/skeleton/ 下的文件和 .todo( / .skip( 行算已测。
 *
 *   node scripts/rule-skeleton-gen.mjs           生成（可重复跑，输出稳定：按 ID 排序、无时间戳）
 *   node scripts/rule-skeleton-gen.mjs --check   比对磁盘上的骨架是否过期，并断言不变式；不写文件
 *
 * 输入（默认值可用参数覆盖）：
 *   --baseline <文件>   默认 ~/Opensource_CRM/.claude/skills/crm-start/scripts/mech-test-baseline.txt
 *   --no-test <文件>    默认同目录 mech-no-code-test.txt（行格式「ID | 主题键 | 理由」）
 *   --dir <客户目录>    总表所在目录，默认 ~/Opensource_CRM/05-反馈与复盘/客户-Even；主题键由同目录 mech_check.py --keys 取（和闸门同一个解析）
 *
 * 不变式（--check 和生成后都断言）：骨架 S、已测 T、无需测试名单 N 两两不重叠，且 S ∪ T ∪ N = 基线 B ∪ T。
 * 骨架文件里的 ID 只出现在 it.todo 行，注释不写 ID。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const 仓库 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 骨架目录 = path.join(仓库, "tests/skeleton");
const 技能脚本 = path.join(os.homedir(), "Opensource_CRM/.claude/skills/crm-start/scripts");

let 比差 = "";
const 参数 = process.argv.slice(2);
const 取 = (名, 默认) => {
  const i = 参数.indexOf(名);
  return i >= 0 && 参数[i + 1] ? 参数[i + 1] : 默认;
};
const 基线文件 = 取("--baseline", path.join(技能脚本, "mech-test-baseline.txt"));
const 名单文件 = 取("--no-test", path.join(技能脚本, "mech-no-code-test.txt"));
const 客户目录 = 取("--dir", path.join(os.homedir(), "Opensource_CRM/05-反馈与复盘/客户-Even"));
const 检查 = 参数.includes("--check");

const ID形 = /^[PM]-[A-Za-z一-鿿]+-\d{2}$/;
const ID们 = /[PM]-[^-\s|"`'()]+-[0-9]{2}/g;
const 字典序 = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function 读行(f) {
  return fs.readFileSync(f, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

const 允许缺 = 参数.includes("--allow-missing");
for (const f of [基线文件, 名单文件]) {
  if (!fs.existsSync(f)) {
    // --check 找不到清单：退出 2（不能悄悄放行）；只有显式 --allow-missing 才退出 0。普通生成模式找不到仍跳过退出 0
    const 说明 = `找不到 ${f}（这份清单在 Opensource_CRM 的 skills 里，不在产品仓库）`;
    if (检查 && !允许缺) { console.error(`不过：${说明}。确实不在本机可加 --allow-missing`); process.exit(2); }
    console.log(`跳过：${说明}`);
    process.exit(0);
  }
}

const 基线 = new Set(读行(基线文件));
const 无需 = new Map(读行(名单文件).map((l) => { const [id, 键] = l.split("|").map((x) => x.trim()); return [id, 键]; }));

// 主题键：同一个解析（mech_check.py --keys）
const 键结果 = spawnSync("python3", [path.join(path.dirname(基线文件), "mech_check.py"), 客户目录, "--keys"], { encoding: "utf8" });
if (键结果.status !== 0) {
  console.error(`取主题键失败（mech_check.py --keys 退出 ${键结果.status}）：${键结果.stdout}${键结果.stderr}`);
  process.exit(2);
}
const 主题键 = new Map(键结果.stdout.split("\n").filter(Boolean).map((l) => l.split("\t")));

// 已测 T：tests 下（不含 tests/skeleton/）、不在 .todo( / .skip( 行里出现的规则 ID，同 mech_check.tested_ids
function 已测们() {
  const out = new Set();
  const 走 = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (p !== 骨架目录 && e.name !== "node_modules") 走(p); return; }
    let 文本;
    try { 文本 = fs.readFileSync(p, "utf8"); } catch { return; }
    for (const 行 of 文本.split("\n")) {
      if (行.includes(".todo(") || 行.includes(".skip(")) continue;
      for (const m of 行.match(ID们) ?? []) if (ID形.test(m)) out.add(m);
    }
  });
  走(path.join(仓库, "tests"));
  return out;
}
const T = 已测们();
// 真比对（--check）：和 mech_check.tested_ids 同源逻辑算出的已测集合必须一致（后者用 git grep HEAD，所以只比已提交的 tests）
if (检查) {
  const py = "import sys,json; sys.path.insert(0,sys.argv[1]); import mech_check as m; r=m.tested_ids(sys.argv[2],'HEAD'); print(json.dumps(None if r is None else sorted(r)))";
  const 比 = spawnSync("python3", ["-I", "-c", py, path.dirname(基线文件), 仓库], { encoding: "utf8" });
  let 对方 = null;
  try { 对方 = JSON.parse(比.stdout); } catch {}
  if (比.status !== 0 || 对方 === null) { console.error(`取 mech_check 已测集合失败：${比.stderr}`); process.exit(2); }
  const 甲 = [...T].filter((x) => !对方.includes(x));
  const 乙 = 对方.filter((x) => !T.has(x));
  if (甲.length || 乙.length) 比差 = `已测集合与 mech_check.tested_ids 不一致：只在生成器 [${甲.join("、")}]，只在 mech_check [${乙.join("、")}]`;
}
const N = new Set(无需.keys());
const S = new Set([...基线].filter((id) => !N.has(id) && !T.has(id)));

const 前缀 = (id) => id.replace(/-\d{2}$/, "");
const 缺键 = [...S].filter((id) => !主题键.has(id));
if (缺键.length) { console.error(`这些 ID 在总表二节找不到主题键：${缺键.join("、")}`); process.exit(2); }

const 期望 = new Map();
for (const id of [...S].sort(字典序)) {
  const k = 前缀(id);
  if (!期望.has(k)) 期望.set(k, []);
  期望.get(k).push(id);
}
const 文件内容 = (ids) =>
  [
    "// 自动生成：node scripts/rule-skeleton-gen.mjs（别手改）。排队清单，不算已测；写完真用例后重新生成，这条就消失。",
    "// 主题键用 mech_get.py <ID> 查，不进仓库。",
    'import { it } from "vitest";',
    "",
    ...ids.map((id) => `it.todo(${JSON.stringify(id)});`),
    "",
  ].join("\n");
const 期望文件 = new Map([...期望].map(([k, ids]) => [`${k}.skeleton.test.ts`, 文件内容(ids)]));

// 不变式断言
const 错 = [];
if (比差) 错.push(比差);
const 交 = (a, b) => [...a].filter((x) => b.has(x));
for (const [名, a, b] of [["骨架", S, T], ["骨架", S, N], ["已测", T, N]]) {
  const x = 交(a, b);
  if (x.length) 错.push(`${名}与${名 === "已测" ? "无需测试名单" : b === T ? "已测" : "无需测试名单"}有重叠：${x.join("、")}`);
}
const 左 = new Set([...S, ...T, ...N]);
const 右 = new Set([...基线, ...T]);
const 左多 = [...左].filter((x) => !右.has(x));
const 右多 = [...右].filter((x) => !左.has(x));
if (左多.length) 错.push(`骨架∪已测∪无需测试名单 比 基线∪已测 多出：${左多.join("、")}`);
if (右多.length) 错.push(`基线∪已测 比 骨架∪已测∪无需测试名单 多出：${右多.join("、")}`);
const 名单外 = [...N].filter((x) => !基线.has(x));
if (名单外.length) 错.push(`无需测试名单里有不在基线的 ID（只许排除基线里的）：${名单外.join("、")}`);

const 现有 = fs.existsSync(骨架目录) ? fs.readdirSync(骨架目录).filter((f) => f.endsWith(".skeleton.test.ts")) : [];
if (检查) {
  for (const [f, c] of 期望文件) {
    const p = path.join(骨架目录, f);
    if (!fs.existsSync(p) || fs.readFileSync(p, "utf8") !== c) 错.push(`骨架过期：${f}（重新跑 node scripts/rule-skeleton-gen.mjs）`);
  }
  for (const f of 现有) if (!期望文件.has(f)) 错.push(`骨架多余：${f}（重新跑 node scripts/rule-skeleton-gen.mjs）`);
} else {
  if (错.length === 0) {
    fs.mkdirSync(骨架目录, { recursive: true });
    for (const f of 现有) if (!期望文件.has(f)) fs.unlinkSync(path.join(骨架目录, f));
    for (const [f, c] of 期望文件) fs.writeFileSync(path.join(骨架目录, f), c);
  }
}
console.log(`基线 ${基线.size}；骨架 ${S.size} 条 / ${期望文件.size} 个文件；已测（tests 里真用例引用的规则 ID）${T.size}；无需测试名单 ${N.size}`);
if (错.length) {
  console.error(`${错.length} 处不过：\n - ${错.join("\n - ")}`);
  process.exit(1);
}
console.log(检查 ? "骨架是新的，不变式成立" : "已生成，不变式成立");
