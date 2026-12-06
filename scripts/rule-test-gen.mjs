#!/usr/bin/env node
/**
 * 规则映射生成器（B2-12b）：rule-map.json（手写、进评审）-> tests/permissions/rules-mapped.generated.test.ts。
 *
 *   node scripts/rule-test-gen.mjs                  生成（可重复跑，输出稳定：按 ID 排序、无时间戳）
 *   node scripts/rule-test-gen.mjs --check          离线静态检查：映射格式、入口都在 expected.json、生成物没过期（推送前钩子用，不需要总表）
 *   node scripts/rule-test-gen.mjs --check --text   另外对总表原文核「点名」（要本机有总表；经 mech_get.py，不另写一份解析）
 *
 * 契约：生成的用例对每个「入口 × 身份」读 expected.json 的格子，和映射期望比；不等 = 红
 * （红了要人判是规则旧还是代码有 bug，不自动改）。expected.json 本身由 tests/permissions/matrix.test.ts 逐格对现行代码，所以映射 = 代码实际结果。
 * 用例名只写规则 ID（主题键可能含人名，不进仓库）。生成后再跑 node scripts/rule-skeleton-gen.mjs，对应骨架 it.todo 会消失。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const 仓库 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 映射文件 = path.join(仓库, "tests/permissions/rule-map.json");
const 表文件 = path.join(仓库, "tests/permissions/expected.json");
const 输出文件 = path.join(仓库, "tests/permissions/rules-mapped.generated.test.ts");
const 参数 = process.argv.slice(2);
const 取 = (名, 默认) => { const i = 参数.indexOf(名); return i >= 0 && 参数[i + 1] ? 参数[i + 1] : 默认; };
const 检查 = 参数.includes("--check");
const 核原文 = 参数.includes("--text");
const 客户目录 = 取("--dir", path.join(os.homedir(), "Opensource_CRM/05-反馈与复盘/客户-Even"));
const 技能脚本 = path.join(os.homedir(), "Opensource_CRM/.claude/skills/crm-start/scripts");

const 身份们 = ["销售", "市场", "经理", "老板"]; // 未登录不由规则点名，另有矩阵守
const 格值 = new Set(["放行", "401", "403", "404", "400"]);
const 矩阵值 = (v) => (v === "允许" ? "放行" : v);
const ID形 = /^[PM]-[A-Za-z一-鿿]+-\d{2}$/;
const 字典序 = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const 映射原文 = fs.readFileSync(映射文件, "utf8");
const 映射 = JSON.parse(映射原文).映射;
const 表 = JSON.parse(fs.readFileSync(表文件, "utf8")).接口;
const 指纹 = crypto.createHash("sha256").update(映射原文).digest("hex").slice(0, 16);

const 错 = [];
const ids = Object.keys(映射).sort(字典序);
for (const id of ids) {
  const r = 映射[id];
  if (!ID形.test(id)) 错.push(`${id}：不是规则 ID`);
  if (!Array.isArray(r.入口) || !r.入口.length) 错.push(`${id}：入口要写成非空数组`);
  if (!r.来源 || !Array.isArray(r.代码) || !r.代码.length) 错.push(`${id}：缺出处（来源、代码 文件:行）`);
  for (const e of r.入口 ?? []) {
    if (!表[e]) 错.push(`${id}：入口「${e}」不在 expected.json（被删或改名了？）`);
  }
  const 期 = r.期望 ?? {};
  if (!Object.keys(期).length) 错.push(`${id}：期望为空`);
  for (const [who, v] of Object.entries(期)) {
    if (!身份们.includes(who)) 错.push(`${id}：身份「${who}」不认（只认 ${身份们.join(" / ")}）`);
    if (!格值.has(v)) 错.push(`${id}：${who} 的值「${v}」不是格值`);
    const 点 = r.点名?.[who];
    if (点) continue;
    // 没有原文点名的身份：只许在「只有」行里断言为被拒
    if (!(r.只有 && r.只有 !== who && 期[r.只有] === "放行" && v !== "放行")) {
      错.push(`${id}：身份「${who}」没有原文点名，也不是「只有」行里的被拒身份`);
    }
  }
  if (r.只有 && !(r.点名?.[r.只有] ?? "").includes("只")) 错.push(`${id}：写了「只有」，但对应点名片段里没有「只」字`);
  for (const [who] of Object.entries(r.点名 ?? {})) if (!(who in 期)) 错.push(`${id}：点名了「${who}」但期望里没有`);
}

// 与 expected.json 同格冲突（契约本身）：--check 报错；生成时照常写出并报错退出，生成的用例运行时同样红
const 冲突 = [];
for (const id of ids) {
  const r = 映射[id];
  for (const e of r.入口 ?? []) {
    for (const [who, v] of Object.entries(r.期望 ?? {})) {
      const 格 = 表[e]?.[who];
      if (格 !== undefined && 矩阵值(格) !== v) 冲突.push(`${id}：入口「${e}」的 ${who}，映射写 ${v}，expected.json 现为 ${格}`);
    }
  }
}

if (核原文) {
  for (const id of ids) {
    const 出 = spawnSync("python3", ["-I", path.join(技能脚本, "mech_get.py"), "--dir", 客户目录, "--full", "--width", "100000", id], { encoding: "utf8" });
    const 行 = (出.stdout ?? "").split("\n").find((l) => l.startsWith(`${id} | `));
    if (!行) { 错.push(`${id}：mech_get 取不到规则原文`); continue; }
    const 规则 = 行.split(" | ")[2] ?? "";
    for (const [who, 片] of Object.entries(映射[id].点名 ?? {})) {
      if (!规则.includes(片)) 错.push(`${id}：${who} 的点名片段「${片}」不在规则原文里`);
    }
  }
}

const 内容 = [
  "// 自动生成：node scripts/rule-test-gen.mjs（别手改）。规则映射契约：映射期望 = expected.json 的格子（后者由 matrix.test.ts 对现行代码逐格）。",
  `// 映射指纹 ${指纹}`,
  'import { describe, it, expect } from "vitest";',
  'import fs from "node:fs";',
  'import path from "node:path";',
  "",
  "type 行 = { 入口: string[]; 期望: Record<string, string> };",
  `const 映射: Record<string, 行> = ${JSON.stringify(Object.fromEntries(ids.map((id) => [id, { 入口: 映射[id].入口, 期望: 映射[id].期望 }])), null, 2)};`,
  "const 表 = JSON.parse(fs.readFileSync(path.resolve(__dirname, \"expected.json\"), \"utf8\")).接口 as Record<string, Record<string, string>>;",
  'const 矩阵值 = (v: string) => (v === "允许" ? "放行" : v);',
  "",
  "function 核(id: string) {",
  "  const r = 映射[id];",
  "  for (const e of r.入口) {",
  "    expect(表[e], `入口 ${e} 不在 expected.json`).toBeTruthy();",
  "    for (const [who, v] of Object.entries(r.期望)) expect(矩阵值(表[e][who]), `${e} × ${who}`).toBe(v);",
  "  }",
  "}",
  "",
  'describe("规则映射契约", () => {',
  ...ids.map((id) => `  it(${JSON.stringify(id)}, () => 核(${JSON.stringify(id)}));`),
  "});",
  "",
].join("\n");

// 入口行带 bug 标记、或映射身份对应的格子是 400：规则映射不能建在已知越权 / 参数错先于权限的格子上
const 不可信 = [];
for (const id of ids) {
  for (const e of 映射[id].入口 ?? []) {
    if (表[e]?.bug) 不可信.push(`${id}：入口「${e}」带 bug 标记，映射不能建在已知越权的行上`);
    for (const who of Object.keys(映射[id].期望 ?? {})) {
      if (表[e]?.[who] === "400") 不可信.push(`${id}：入口「${e}」的 ${who} 格是 400（参数错先于权限判断），测不出权限`);
    }
  }
}

if (检查) {
  错.push(...冲突, ...不可信);
  if (!fs.existsSync(输出文件) || fs.readFileSync(输出文件, "utf8") !== 内容) 错.push("生成物过期：tests/permissions/rules-mapped.generated.test.ts（重新跑 node scripts/rule-test-gen.mjs）");
} else if (!错.length) {
  fs.writeFileSync(输出文件, 内容);
}
console.log(`映射 ${ids.length} 行 / 用例 ${ids.length} 条 / 入口格 ${ids.reduce((n, id) => n + 映射[id].入口.length * Object.keys(映射[id].期望).length, 0)} 个`);
if (!检查 && 冲突.length) 错.push(...冲突);
if (错.length) { console.error(`${错.length} 处不过：\n - ${错.join("\n - ")}`); process.exit(1); }
console.log(检查 ? "映射与生成物都是新的" : "已生成");
