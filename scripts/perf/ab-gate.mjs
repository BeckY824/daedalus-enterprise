#!/usr/bin/env node
/**
 * 速度闸门的复判：第一台机器超线后，在同一台机器上把「改之前」和「改之后」交替各压几次，比前后。
 *
 * 为什么要有：12-27～12-31 班车检查红 38 次，34 次有速度，13 次只有速度；同一份代码换台机器就一绿一红。
 * 原来靠「机器系数」（gate-line.mjs，拿纯 CPU 探针推算机器慢多少）放宽线，推不准；换一台机器重测，抽到的常常还是慢机。
 * 前后两版在同一台机器上轮流压，机器快慢对两边一样，差出来的才是代码。
 *
 * 判红（任一条）：
 *   1 某页改后 p95 ≥ 原来的线（不乘机器系数），而且比改前慢 15% 以上；
 *   2 有页超线，而且各页平均比改前慢 8% 以上（单页都不到 15%，合起来是真慢）；
 *   3 改后有请求出错。
 * 两版一样超线 = 机器慢，不红，但在 Summary 写明。小步慢慢变慢这里看不出来：每批收尾用 perf-ab.yml 和上一批的线上版比一次。
 *
 * 用法：node scripts/perf/ab-gate.mjs --base <改前的完整副本，已装依赖> --mode A|B --out <目录> [--times 3] [--drift]
 *   --drift 不看线，只比前后（批末和上一批的线上版比，查小步慢慢变慢）
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const 单页慢 = 1.15;
export const 整体慢 = 1.08;
const 中位 = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** 头 / 基：各次的 result.json。返回 { 红, 原因, 表 } */
export function 比前后(头, 基, 线, 只比前后 = false) {
  if (!头.length || !基.length) return { 红: true, 原因: ["没压成"], 表: [] };
  const 原因 = [];
  const 表 = Object.keys(头[0].load.pages).map((页) => {
    const 取 = (组) => 组.map((r) => r.load.pages[页]?.p95).filter((v) => v != null);
    const h = 取(头), b = 取(基);
    if (h.length !== 头.length) 原因.push(`${页} 有一次没量到`);
    if (!h.length || !b.length) return { 页, 后: h.length ? 中位(h) : null, 前: null, 比: null }; // 新加的页没有改前可比
    return { 页, 后: 中位(h), 前: 中位(b), 比: +(中位(h) / 中位(b)).toFixed(3) };
  });
  const 超 = 表.filter((x) => x.后 != null && (只比前后 ? x.比 !== null : x.后 >= 线)); // 批末比漂移时不看线，每页都算
  for (const x of 超) {
    if (x.比 === null) 原因.push(`${x.页} p95 ${x.后} ms 超线，没有改前可比`);
    else if (x.比 > 单页慢) 原因.push(`${x.页} p95 ${x.前} → ${x.后} ms，慢 ${Math.round((x.比 - 1) * 100)}%`);
  }
  const 比们 = 表.filter((x) => x.比 !== null).map((x) => x.比);
  const 整体 = 比们.length ? +Math.exp(比们.reduce((s, v) => s + Math.log(v), 0) / 比们.length).toFixed(3) : null;
  if (超.length && 整体 !== null && 整体 > 整体慢) 原因.push(`各页平均慢 ${Math.round((整体 - 1) * 100)}%`);
  const 错 = 头.reduce((s, r) => s + r.load.all.errors, 0);
  if (错) 原因.push(`改后有 ${错} 次请求出错`);
  return { 红: 原因.length > 0, 原因, 表, 整体, 超线页: 超.map((x) => x.页) };
}

/** 第一台红了，要不要转同机复判：只有页面 p95 超线才转；首屏 JS 超重、请求出错和机器快慢无关，直接红 */
export function 该复判(r) {
  return !!r?.load && r.load.all.errors === 0 && Object.values(r.firstJs ?? {}).every((v) => v.pass);
}

const 直接跑 = process.argv[1] === fileURLToPath(import.meta.url);
if (直接跑 && process.argv[2] === "--should-retry") {
  let r = null;
  try { r = JSON.parse(fs.readFileSync(process.argv[3], "utf8")); } catch { /* 没有结果 = 压测本身没跑成，不复判 */ }
  process.exit(该复判(r) ? 0 : 1);
}
if (直接跑) {
  const 参 = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]]] : a), []));
  if (!参.base || !参.out || !["A", "B"].includes(参.mode)) throw new Error("用法见文件头");
  const 线 = 参.mode === "A" ? 300 : 400;
  const 次 = Number(参.times ?? 3);
  const 漂移 = process.argv.includes("--drift");
  const 仓 = { 头: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), 基: path.resolve(参.base) };
  const 出 = path.resolve(参.out);
  const 压 = (谁, 去, args) => execFileSync("node", ["scripts/perf/enterprise-p95.mjs", "--out", 去, "--scale", "1", "--extra", ...args], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, GATE: "" } });
  for (const 谁 of ["基", "头"]) {
    const 去 = path.join(出, 谁 === "头" ? "head" : "base");
    压(谁, 去, ["--prepare-only"]);
    if (参.mode === "B") execFileSync("npx", ["tsx", "scripts/perf/enterprise-org-seed.ts"], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, DATABASE_URL: `file:${去}/crm.db`, SEED: `${去}/seed.json`, NODE_ENV: "development" } });
    execFileSync("npx", ["next", "build"], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, CRM_ENTERPRISE: "1", DATABASE_URL: `file:${去}/crm.db`, AUTH_SECRET: "perf-only-secret-not-used-anywhere-else-0123456789", TZ: "Asia/Shanghai", LLM_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1" } });
  }
  // 头基基头头基：机器中途变快变慢，两边摊到的差不多
  const 收 = { 头: [], 基: [] };
  for (let i = 0; i < 次; i++) for (const 谁 of i % 2 ? ["基", "头"] : ["头", "基"]) {
    const 去 = path.join(出, 谁 === "头" ? "head" : "base");
    压(谁, 去, ["--skip-build", "--reuse-db", "--duration", "40", "--rounds", "2", "--limit", String(线)]);
    收[谁].push(JSON.parse(fs.readFileSync(path.join(去, "result.json"), "utf8")));
  }
  const r = 比前后(收.头, 收.基, 线, 漂移);
  const md = [
    `### 速度闸门 ${参.mode} 同机比前后：${r.红 ? "红" : "过"}`, "",
    r.红 ? `**${r.原因.join("；")}**` : 漂移 ? "没有明显变慢。" : r.超线页.length ? `改前改后一样超线（${r.超线页.join("、")}），是这台机器慢，不是代码变慢。` : "改后没有页超线。",
    "", `线 ${线} ms，两版各压 ${次} 次轮流来，取中位数；各页平均是改前的 ${r.整体 ?? "-"} 倍。`, "",
    "| 页面 | 改前 p95 | 改后 p95 | 倍数 |", "|---|---|---|---|", ...r.表.map((x) => `| ${x.页} | ${x.前 ?? "-"} | ${x.后 ?? "-"} | ${x.比 ?? "-"} |`), "",
  ].join("\n");
  fs.writeFileSync(path.join(出, "ab.md"), md);
  fs.writeFileSync(path.join(出, "ab.json"), JSON.stringify(r, null, 2));
  console.log(md);
  if (r.红) console.log(`::error title=速度变慢::${r.原因.join("；")}`);
  process.exit(r.红 ? 1 : 0);
}
