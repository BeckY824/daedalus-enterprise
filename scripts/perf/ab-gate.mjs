#!/usr/bin/env node
/**
 * 速度闸门的复判：第一台机器超线后，在同一台机器上把「改之前」和「改之后」交替各压几次，比前后。
 *
 * 为什么要有：12-27～12-31 班车检查红 38 次，34 次有速度，13 次只有速度；同一份代码换台机器就一绿一红。
 * 原来靠「机器系数」（gate-line.mjs，拿纯 CPU 探针推算机器慢多少）放宽线，推不准；换一台机器重测，抽到的常常还是慢机。
 * 前后两版在同一台机器上轮流压，机器快慢对两边一样，差出来的才是代码。
 *
 * 判红（任一条）：
 *   1 某页改后 p95 到了线的 75%（不乘机器系数；走到复判说明第一台已经超线，换到快机上没过线也要看），而且比改前慢 15% 以上、改后每一次都比改前每一次慢：
 *     看单人打开的 p50；或 30 人同时用的 p95，这时同一页 30 人的 p50 也要慢 8% 以上、也次次都慢（只看 p95，三次对三次光凭运气就会红）；
 *     p95 慢到 1.8 倍以上、次次都慢的，不看 p50 直接红：只有管理员、经理那一成多请求变慢时，p50 纹丝不动（同一份代码的 p95 次次都慢时最多差 1.56 倍）；
 *   2 有页到了这个数，而且各页平均比改前慢 8% 以上（看单人 p50 和 30 人 p50，任一个），三对里每一对都慢；
 *   3 改后有请求出错、改后少了页、数没量到；改前那版自己出错也红（没法比）。
 * 为什么不只比 p95 的中位数：12-31 校准，同一份代码 30 人压测的 p95 单页能差到 1.56 倍、各页平均差 1.16 倍；
 *   单人 p50 单页只差 6% 以内、平均 2% 以内。所以要求「每一次都慢」，平均只看 p50。
 * 看不出来的：只在多人同时用时才慢的一页，B 档慢 1.3 倍漏约三分之二、1.5 倍漏约四成；只对少数角色慢、不到 1.8 倍的也会漏（12-31 按校准日志试算）；
 *   所有页一起慢、或单人打开也慢 1.3 倍以上的，试算全抓到。
 * 两版一样超线 = 机器慢，不红，但在 Summary 写明。小步慢慢变慢这里看不出来：每批收尾用 perf-ab.yml 和上一批的线上版比一次。
 *
 * 用法：node scripts/perf/ab-gate.mjs --base <改前的完整副本，已装依赖> --mode A|B --out <目录> [--times 3] [--drift]
 *   --drift 不看线，只比前后（批末和上一批的线上版比，查小步慢慢变慢）
 *     红的理由全是 30 人那项、单人没变慢时，两版再各压一遍，两遍都红才红（多人压测偶尔自己晃，单人稳）；单人慢、出错、没量到的照旧一次就红
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const 单页慢 = 1.15;
export const 整体慢 = 1.08;
export const 近线 = 0.75;
export const 尾巴慢 = 1.8;
const 中位 = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

const 比两组 = (h, b) => (h.length && b.length ? { 比: +(中位(h) / 中位(b)).toFixed(3), 分开: Math.min(...h) > Math.max(...b) } : null);
const 几何平均 = (xs) => Math.exp(xs.reduce((s, v) => s + Math.log(v), 0) / xs.length);
/** 各页 p50 的平均倍数；第 i 次改后和第 i 次改前是挨着压的一对，每对各算一个 */
function 整体比(头, 基, 取页) {
  const 有 = (r, p) => 取页(r)?.[p]?.p50 > 0;
  const 页们 = Object.keys(取页(头[0]) ?? {}).filter((p) => [...头, ...基].every((r) => 有(r, p)));
  if (!页们.length) return null;
  const 对 = 头.slice(0, 基.length).map((h, i) => +几何平均(页们.map((p) => 取页(h)[p].p50 / 取页(基[i])[p].p50)).toFixed(3));
  return { 比: +几何平均(页们.map((p) => 中位(头.map((r) => 取页(r)[p].p50)) / 中位(基.map((r) => 取页(r)[p].p50)))).toFixed(3), 对 };
}

/** 头 / 基：各次的 result.json。返回 { 红, 原因, 表, 只多人 }；只多人 = 红了，且理由全来自 30 人同时用那项 */
export function 比前后(头, 基, 线, 只比前后 = false) {
  if (!头.length || !基.length) return { 红: true, 原因: ["没压成"], 表: [] };
  const 原因 = [], 多人项 = new Set();
  const 记多人 = (话) => { 原因.push(话); 多人项.add(话); };
  const 单人慢了 = (x) => x.单人?.比 > 单页慢 && x.单人.分开;
  const 表 = [...new Set([...头, ...基].flatMap((r) => Object.keys(r.load.pages)))].map((页) => {
    const 取 = (组, 哪 = "load", 数 = "p95") => 组.map((r) => (哪 === "load" ? r.load.pages : r.single)?.[页]?.[数]).filter(Number.isFinite);
    const h = 取(头), b = 取(基);
    if (h.length !== 头.length || 取(头, "single", "p50").length !== 头.length || 取(头, "load", "p50").length !== 头.length) 原因.push(`${页} 有一次没量到`);
    if (!h.length || !b.length) return { 页, 后: h.length ? 中位(h) : null, 前: null, 比: null }; // 新加的页没有改前可比
    return { 页, 后: 中位(h), 前: 中位(b), 比: +(中位(h) / 中位(b)).toFixed(3), 分开: Math.min(...h) > Math.max(...b), 多人: 比两组(取(头, "load", "p50"), 取(基, "load", "p50")), 单人: 比两组(取(头, "single", "p50"), 取(基, "single", "p50")) };
  });
  if (!表.length) 原因.push("一页都没量到");
  const 超线页 = 表.filter((x) => x.后 >= 线).map((x) => x.页);
  const 超 = 表.filter((x) => x.后 != null && (只比前后 ? x.比 !== null : x.后 >= (x.比 === null ? 线 : 线 * 近线))); // 批末比漂移时不看线，每页都算
  for (const x of 超) {
    if (x.比 === null) 原因.push(`${x.页} p95 ${x.后} ms 超线，没有改前可比`);
    else if (x.比 > 单页慢 && x.分开 && (x.比 > 尾巴慢 || (x.多人?.比 > 整体慢 && x.多人.分开))) (单人慢了(x) ? (话) => 原因.push(话) : 记多人)(`${x.页} p95 ${x.前} → ${x.后} ms，慢 ${Math.round((x.比 - 1) * 100)}%`);
    else if (单人慢了(x)) 原因.push(`${x.页} 单人打开慢 ${Math.round((x.单人.比 - 1) * 100)}%`);
  }
  const 单人整体 = 整体比(头, 基, (r) => r.single), 多人整体 = 整体比(头, 基, (r) => r.load.pages);
  for (const [名, z] of [["单人", 单人整体], ["30 人", 多人整体]]) if (超.length && z && z.比 > 整体慢 && z.对.every((v) => v > 1)) (名 === "单人" ? (话) => 原因.push(话) : 记多人)(`各页平均慢 ${Math.round((z.比 - 1) * 100)}%（${名} p50）`);
  const 错 = 头.reduce((s, r) => s + r.load.all.errors, 0);
  if (!Number.isFinite(错)) 原因.push("改后出错数没量到");
  if (错) 原因.push(`改后有 ${错} 次请求出错`);
  const 基错 = 基.reduce((s, r) => s + r.load.all.errors, 0);
  if (基错) 原因.push(`改前那版有 ${基错} 次请求出错，没法比`);
  return { 红: 原因.length > 0, 原因, 表, 整体: { 单人: 单人整体, 多人: 多人整体 }, 超线页, 只多人: 原因.length > 0 && 原因.every((话) => 多人项.has(话)) };
}

/**
 * 压一遍() 给 { 头, 基 }。比漂移时第一遍只红在 30 人那项，就再压一遍，两遍都红才红。
 * 重压那遍没压成 = 没结论，按红处理，不当过。返回最后一遍的结果，另带 各遍结果 / 各次
 */
export async function 判(压一遍, 线, 只比前后 = false) {
  const 各次 = [await 压一遍()];
  const 一 = 比前后(各次[0].头, 各次[0].基, 线, 只比前后);
  if (!只比前后 || !一.只多人) return { ...一, 各遍: [一], 各次 };
  try {
    各次.push(await 压一遍());
  } catch (e) {
    return { ...一, 原因: [`重压那遍没压成，没有结论（${e.message}）；第一遍：${一.原因.join("；")}`], 各遍: [一], 各次 };
  }
  const 二 = 比前后(各次[1].头, 各次[1].基, 线, 只比前后);
  return { ...二, 各遍: [一, 二], 各次 };
}

/** 一遍的说明和表，写进 Summary */
function 一遍的表(r) {
  return [
    `各页平均（p50）是改前的：单人 ${r.整体?.单人?.比 ?? "-"} 倍、30 人 ${r.整体?.多人?.比 ?? "-"} 倍。`, "",
    "| 页面 | 改前 p95 | 改后 p95 | 倍数 | 单人 p50 倍数 |", "|---|---|---|---|---|", ...r.表.map((x) => `| ${x.页} | ${x.前 ?? "-"} | ${x.后 ?? "-"} | ${x.比 ?? "-"} | ${x.单人?.比 ?? "-"} |`), "",
  ].join("\n");
}

export function 写报告(r, { mode, 线, 次, 漂移 }) {
  const 重压过 = r.各次.length > 1;
  return [
    `### 速度闸门 ${mode} 同机比前后：${r.红 ? "红" : "过"}`, "",
    r.红 ? `**${r.原因.join("；")}**` : 重压过 ? "只有 30 人那项红过一遍，重压没再红，不算变慢。" : 漂移 ? "没有明显变慢。" : r.超线页.length ? `有页超线（${r.超线页.join("、")}），但改前在这台机器上也差不多，不算代码变慢。` : "改后没有页超线。",
    "", `线 ${线} ms，两版各压 ${次} 次轮流来，取中位数。`, "",
    ...(重压过
      ? r.各遍.flatMap((x, i) => [`#### 第 ${i + 1} 遍：${x.红 ? `红（${x.原因.join("；")}）` : "过"}`, "", 一遍的表(x)])
      : [一遍的表(r)]),
  ].join("\n");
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
  // 上一版还占着端口的话，压到的是旧版：两边会“一样快”，真变慢也绿
  const 端口空了 = async () => {
    for (let i = 0; i < 60; i++) { try { await fetch("http://127.0.0.1:3570/login"); } catch { return; } await new Promise((ok) => setTimeout(ok, 500)); }
    throw new Error("3570 上一版 30 秒没退，不压（会压到旧版）");
  };
  const 压 = (谁, 去, args) => execFileSync("node", ["scripts/perf/enterprise-p95.mjs", "--out", 去, "--scale", "1", "--extra", ...args], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, GATE: "" } });
  for (const 谁 of ["基", "头"]) {
    const 去 = path.join(出, 谁 === "头" ? "head" : "base");
    压(谁, 去, ["--prepare-only"]);
    if (参.mode === "B") execFileSync("npx", ["tsx", "scripts/perf/enterprise-org-seed.ts"], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, DATABASE_URL: `file:${去}/crm.db`, SEED: `${去}/seed.json`, NODE_ENV: "development" } });
    execFileSync("npx", ["next", "build"], { cwd: 仓[谁], stdio: "inherit", env: { ...process.env, CRM_ENTERPRISE: "1", DATABASE_URL: `file:${去}/crm.db`, AUTH_SECRET: "perf-only-secret-not-used-anywhere-else-0123456789", TZ: "Asia/Shanghai", LLM_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1" } });
  }
  // 头基基头头基：机器中途变快变慢，两边摊到的差不多
  const 压一遍 = async () => {
    const 收 = { 头: [], 基: [] };
    for (let i = 0; i < 次; i++) for (const 谁 of i % 2 ? ["基", "头"] : ["头", "基"]) {
      const 去 = path.join(出, 谁 === "头" ? "head" : "base");
      const 果 = path.join(去, "result.json");
      await 端口空了();
      fs.rmSync(果, { force: true }); // 这次没写出结果就该报错，不能读到上一次的
      压(谁, 去, ["--skip-build", "--reuse-db", "--duration", "40", "--rounds", "2", "--limit", String(线)]);
      收[谁].push(JSON.parse(fs.readFileSync(果, "utf8")));
    }
    return 收;
  };
  const r = await 判(压一遍, 线, 漂移);
  const md = 写报告(r, { mode: 参.mode, 线, 次, 漂移 });
  fs.writeFileSync(path.join(出, "ab.md"), md);
  fs.writeFileSync(path.join(出, "ab.json"), JSON.stringify(r, null, 2));
  console.log(md);
  if (r.红) console.log(`::error title=速度变慢::${r.原因.join("；")}`);
  process.exit(r.红 ? 1 : 0);
}
