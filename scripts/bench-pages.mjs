#!/usr/bin/env node
/**
 * 发版固定基准：一组固定页面各测 N 次，记「首屏数据到齐」耗时，输出中位数 / P90 / 最小 / 最大，并存 JSON 供改前改后对比。
 * （客户 E-560：以后发版带固定脚本测，改前改后多跑几轮给分布，不再只说一句「差在抖动范围」。）
 *
 * 用法（只读业务数据：只登录、只 GET 页面；但登录会写会话 / 登录留痕，所以只对 3703 这类副本跑，不对正式库跑）：
 *   BENCH_ACCOUNT=<账号> BENCH_PASSWORD=<密码> \
 *   node scripts/bench-pages.mjs --base http://127.0.0.1:3703 --out 改前.json [--warm 1] [--runs 15] [--customer-id <客户 id>] [--pages pool-all,home]
 *   （账号、密码也可用 --account / --password；脚本里不存任何密码，密码优先用环境变量，免得进 shell 历史）
 *
 * 改前改后对比（不开浏览器，只读两份 JSON）：
 *   node scripts/bench-pages.mjs --compare 改前.json 改后.json [--threshold-ms 50] [--threshold-pct 10] [--fail]
 *   每页输出中位数差、P90 差（新 - 旧，正 = 变慢）；差值同时超过 毫秒阈值 和 百分比阈值 的标「变慢」/「变快」；--fail 时有「变慢」、或有「仅旧」/「仅新」的页（两份页面对不上，不能算过）退出码 1。
 *
 * 固定页面（名字固定，改前改后按名字对；--pages 认短键或全名，对不上会列出全部合法名并退出 2）：
 *   pool-all     公海全部（每页20）  /pool?pageSize=20
 *   pool-opp100  公海商机池（每页100） /pool?attr=商机池&pageSize=100
 *   orders       订单池               /pool?attr=订单池
 *   customers    客户列表             /customers
 *   home         首页                 /dashboard
 *   customer     客户详情             /customers/<id>：--customer-id 指定；不给就取客户列表第一行的链接（改前改后要用同一个客户，建议显式给）
 *
 * 「首屏数据到齐」= 从发起跳转，到文档 load 完成且页面里不再有流式骨架（data-testid="page-skeleton"）为止。
 * 每页先暖 --warm 次（默认 1，不计入），再测 --runs 次（默认 15）。每次整页重新跳转（同一登录会话，不清缓存）。
 * 样本表：中位数取中间值（偶数个取中间两个均值）；P90 取最近秩（第 ceil(0.9n) 小）。
 * 注意：改前改后要在同一台机器、同一份数据、同样的并发下跑；别在有压测或构建的时候测。
 */
import process from "node:process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const 固定页面 = [
  { 键: "pool-all", 名: "公海全部（每页20）", 路径: "/pool?pageSize=20" },
  { 键: "pool-opp100", 名: "公海商机池（每页100）", 路径: "/pool?attr=%E5%95%86%E6%9C%BA%E6%B1%A0&pageSize=100" },
  { 键: "orders", 名: "订单池", 路径: "/pool?attr=%E8%AE%A2%E5%8D%95%E6%B1%A0" },
  { 键: "customers", 名: "客户列表", 路径: "/customers" },
  { 键: "home", 名: "首页", 路径: "/dashboard" },
  { 键: "customer", 名: "客户详情", 路径: null }, // 运行时按 --customer-id 或客户列表第一行补
];

/** 中位数 */
export function 中位数(xs) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** 最近秩百分位（p 取 0..1） */
export function 百分位(xs, p) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}
export function 汇总(样本) {
  return { 样本, 中位数: 中位数(样本), P90: 百分位(样本, 0.9), 最小: Math.min(...样本), 最大: Math.max(...样本) };
}

/**
 * 对比两份结果：{ 页: { 中位数差, P90差, 中位数旧, P90旧, 判 } }，差 = 新 - 旧。
 * 判：「变慢」/「变快」= 差的绝对值 > 毫秒阈值 且 > 旧值 × 百分比阈值；否则「持平」。只在一边有的页判「仅旧」/「仅新」。
 */
/** @returns {Record<string, any>} */
export function 对比(旧, 新, { 毫秒 = 50, 百分比 = 10 } = {}) {
  /** @type {Record<string, any>} */
  const 结果 = {};
  const 名们 = [...new Set([...Object.keys(旧.pages ?? {}), ...Object.keys(新.pages ?? {})])];
  for (const 名 of 名们) {
    const a = 旧.pages?.[名], b = 新.pages?.[名];
    if (!a || !b) { 结果[名] = { 判: a ? "仅旧" : "仅新" }; continue; }
    const 超 = (差, 原) => Math.abs(差) > 毫秒 && Math.abs(差) > (原 * 百分比) / 100 ? (差 > 0 ? 1 : -1) : 0;
    const 中差 = b.中位数 - a.中位数, 九差 = b.P90 - a.P90;
    const 方向 = [超(中差, a.中位数), 超(九差, a.P90)];
    const 判 = 方向.includes(1) ? "变慢" : 方向.includes(-1) ? "变快" : "持平";
    结果[名] = { 中位数旧: a.中位数, 中位数新: b.中位数, 中位数差: 中差, P90旧: a.P90, P90新: b.P90, P90差: 九差, 判 };
  }
  return 结果;
}

const 取整 = (n) => (Number.isFinite(n) ? String(Math.round(n)) : "—");
const 带号 = (n) => (Number.isFinite(n) ? `${n > 0 ? "+" : ""}${Math.round(n)}` : "—");

export function 对比表(结果) {
  const 行 = ["| 页面 | 中位数 旧→新 (ms) | 中位数差 | P90 旧→新 (ms) | P90差 | 判定 |", "|---|---|---|---|---|---|"];
  for (const [名, r] of Object.entries(结果)) {
    行.push(r.中位数差 === undefined
      ? `| ${名} | — | — | — | — | ${r.判} |`
      : `| ${名} | ${取整(r.中位数旧)}→${取整(r.中位数新)} | ${带号(r.中位数差)} | ${取整(r.P90旧)}→${取整(r.P90新)} | ${带号(r.P90差)} | ${r.判 === "持平" ? "持平" : `**${r.判}**`} |`);
  }
  return 行.join("\n");
}

function 读参() {
  const 参 = process.argv.slice(2);
  const 取 = (k) => { const i = 参.indexOf(k); return i >= 0 ? 参[i + 1] : undefined; };
  return { 参, 取, 有: (k) => 参.includes(k) };
}

/** 数值参数校验：不合法直接报错退出 2，不悄悄改成默认值 */
export function 数参(名, 值, 要求, 合法) {
  const n = 值 === undefined || String(值).trim() === "" ? NaN : Number(值);
  if (!合法(n)) { console.error(`${名} 必须是${要求}，收到「${值}」`); process.exit(2); }
  return n;
}

/** --pages：短键或全名都认；对不上的列出全部合法名后退出 2（不悄悄丢页）。不给 = 全部 */
export function 选页面(参数) {
  if (参数 === undefined) return [...固定页面];
  const 选 = 参数.split(",").map((x) => x.trim()).filter(Boolean);
  const 找 = (x) => 固定页面.find((p) => p.键 === x || p.名 === x);
  const 错 = 选.filter((x) => !找(x));
  if (!选.length || 错.length) {
    console.error(`--pages 对不上：${错.length ? 错.join("、") : "（空）"}\n合法名：\n` + 固定页面.map((p) => `  ${p.键}  （${p.名}）`).join("\n"));
    process.exit(2);
  }
  return 固定页面.filter((p) => 选.some((x) => 找(x) === p));
}

async function 测(参们) {
  const { 取 } = 参们;
  const base = (取("--base") ?? "").replace(/\/$/, "");
  const 账号 = 取("--account") ?? process.env.BENCH_ACCOUNT ?? "";
  const 密码 = process.env.BENCH_PASSWORD ?? 取("--password") ?? "";
  const 暖 = 数参("--warm", 取("--warm") ?? "1", "非负整数", (n) => Number.isInteger(n) && n >= 0);
  const 次 = 数参("--runs", 取("--runs") ?? "15", "正整数", (n) => Number.isInteger(n) && n >= 1);
  const 输出 = 取("--out") ?? `bench-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  if (!base || !账号 || !密码) {
    console.error("用法：BENCH_ACCOUNT=<账号> BENCH_PASSWORD=<密码> node scripts/bench-pages.mjs --base <http://主机:端口> [--out 结果.json] [--warm 1] [--runs 15] [--customer-id <id>] [--pages 短键1,短键2]\n      node scripts/bench-pages.mjs --compare 旧.json 新.json");
    process.exit(2);
  }
  let 清单 = 选页面(取("--pages")); // 先校验，名字不对不用开浏览器
  const { chromium } = await import("playwright");
  const 浏览器 = await chromium.launch({ headless: true });
  try {
    const 页 = await (await 浏览器.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
    await 页.goto(`${base}/login`, { waitUntil: "load" });
    await 页.fill("#auth-account", 账号);
    await 页.fill("#auth-pw", 密码);
    await Promise.all([页.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }), 页.click('button[type="submit"]')]);

    if (清单.some((p) => p.路径 === null)) {
      let id = 取("--customer-id");
      if (!id) {
        await 页.goto(`${base}/customers`, { waitUntil: "load" });
        const href = await 页.locator('a[href^="/customers/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")).find((h) => /^\/customers\/[^/?#]+$/.test(h ?? "")) ?? null);
        id = href?.split("/")[2];
      }
      if (!id) { console.error("没找到客户 id，请用 --customer-id 指定"); process.exit(2); }
      清单 = 清单.map((p) => (p.路径 === null ? { ...p, 路径: `/customers/${id}` } : p));
    }

    const 一次 = async (路径) => {
      const t0 = performance.now();
      await 页.goto(base + 路径, { waitUntil: "load" });
      await 页.waitForFunction(() => document.readyState === "complete" && !document.querySelector('[data-testid="page-skeleton"]'), null, { timeout: 60000 });
      return performance.now() - t0;
    };

    const 结果 = { meta: { 时间: new Date().toISOString(), 暖, 次, 基址: base }, pages: {} };
    for (const p of 清单) {
      for (let i = 0; i < 暖; i++) await 一次(p.路径);
      const 样本 = [];
      for (let i = 0; i < 次; i++) 样本.push(await 一次(p.路径));
      结果.pages[p.名] = 汇总(样本);
    }
    fs.writeFileSync(输出, JSON.stringify(结果, null, 2));
    console.log("| 页面 | 中位数 | P90 | 最小 | 最大 |  (ms，" + 次 + " 次)\n|---|---|---|---|---|");
    for (const [名, r] of Object.entries(结果.pages)) console.log(`| ${名} | ${取整(r.中位数)} | ${取整(r.P90)} | ${取整(r.最小)} | ${取整(r.最大)} |`);
    console.log(`\n已存 ${输出}`);
  } finally {
    await 浏览器.close();
  }
}

async function 主() {
  const 参们 = 读参();
  const { 参, 取, 有 } = 参们;
  if (有("--compare")) {
    const i = 参.indexOf("--compare");
    const [旧文件, 新文件] = [参[i + 1], 参[i + 2]];
    if (!旧文件 || !新文件) { console.error("用法：--compare 旧.json 新.json"); process.exit(2); }
    const 非负 = (n) => Number.isFinite(n) && n >= 0;
    const 毫秒 = 数参("--threshold-ms", 取("--threshold-ms") ?? "50", "非负数", 非负);
    const 百分比 = 数参("--threshold-pct", 取("--threshold-pct") ?? "10", "非负数", 非负);
    const 结果 = 对比(JSON.parse(fs.readFileSync(旧文件, "utf8")), JSON.parse(fs.readFileSync(新文件, "utf8")), { 毫秒, 百分比 });
    console.log(对比表(结果));
    if (有("--fail") && Object.values(结果).some((r) => r.判 === "变慢" || r.判 === "仅旧" || r.判 === "仅新")) process.exit(1);
    return;
  }
  await 测(参们);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await 主();
