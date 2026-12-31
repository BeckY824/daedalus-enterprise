#!/usr/bin/env node
/**
 * 企业版压测（10-24 结果：30 人 × 10 倍数据，主要页面 p95 < 200 ms）。
 *
 *   node scripts/perf/enterprise-p95.mjs --out <输出目录> [--scale 10] [--duration 180] [--port 3570] [--skip-build] [--reuse-db] [--extra] [--limit 200] [--first-js] [--rounds 1] [--prepare-only]
 *   --pages4    再量公海、渠道、设置、复盘沟通四页（12-14 加）：先在库里补一层数据（enterprise-pages4-seed.ts，1 倍 = 2000 个项目 / 4000 条项目沟通 /
 *               1000 位公海客户 / 100 个渠道 / 2 万条操作日志），只用系统管理员（看得最多的角色）的票据、30 人同时打这四页，
 *               各页 p95 记进 result.json 的 pages4，和 四页线 比。现在 四页拦 = false：只报不拦（超线写进报告，不影响红绿）；
 *               CI 量稳了再把 四页拦 改成 true、四页线 改成量到的值加余量
 *   --switches <快照文件>   （T-0607）快照 = `python3 …/c2q.py switches > 快照.txt`（只读 c2）。把快照里值为 true / false 的开关
 *       各量两遍：「现值」（按 c2 现值写进本机压测库）和「全关」（同批键全 false），每遍重启服务（设置有进程内缓存），输出两组 p50 / p95 对照。
 *       只写 <输出目录>/crm.db，不碰 c2 / 3703 / 3708。--dry：只解析快照、打印两组将写的值，不建库不构建
 *   GATE=1 …   任何一页 p95 ≥ 有效线（= --limit × 机器系数，默认线 200 ms）或有请求出错就以 1 退出。
 *               机器系数（T-0726）：CI 机忽快忽慢，慢机把没变的代码判红；系数 = min(纯 CPU 探针 / 快机基准, 单人基线中位数 / 快机基准, 上限 1.5)，不小于 1，
 *               基准在 scripts/perf/machine-ref.json，算法与「真回归仍红」的理由见 scripts/perf/gate-line.mjs 头注；基准没填 = 只记录探针、线不动
 *   --rows      （T-0580）只量读行数，量完退出，不压测（耗时那套判法、基线不动）。每页用系统管理员开 3 次取最小，和 rowread-budget.json 比，
 *               结果写 <输出目录>/rows.json。默认只报不拦；ROWS_GATE=1 时超上限 / 缺预算 / 没量到 / 打不开就以 1 退出。
 *               --pages4 一起带上就多量那四页；--rows-base <小库那次的 rows.json> 列出超过 12 倍的页；--rows-write-budget 用这次现值 + 30% 重写预算文件
 *   --first-js  再量登录 / 首页 / 客户列表的首屏 JS（HTML 里全部 script 逐个 gzip -6 求和，10-28 P4 的量法），
 *               超 first-js-baseline.json 的上限、或比里面的基线涨 > 10% 也算红。CI 速度闸门用（10-29，测试规划 S12）
 *   --rounds 3  压测那步连压 3 轮（同一个服务、每轮 --duration 秒），每页取 3 轮 p95 的中位数再和 --limit 比；出错数照全部轮加总。
 *               CI 机时快时慢，单轮会偶发超线（11-01 同一个提交重跑一绿一红），CI 速度闸门用 3 轮（11-01）
 *   --prepare-only  只做第 1 步（建库造数据）就退出，不构建、不压。CI 速度闸门 B 片用：先造库，再 org-seed，再 --reuse-db 压（11-17）
 *
 * 流程：
 *   1. <输出目录>/crm.db 新建一份空库（prisma db push），enterprise-seed.ts 造 30 人 + SCALE 倍数据；
 *      --extra 再加一组逾期跟进计划（带节点的订单 2026-10-29 随订单表删了）（见 enterprise-seed.ts，2026-10-25 起），不加就和原来一样、旧基线能比。
 *      --reuse-db 时库里是哪种数据看 <输出目录>/seed.json（没有就是不加的那种），和这次要的对不上就报错
 *   2. next build + next start，按企业版部署包的样子起：CRM_ENTERPRISE=1，不设 DESKTOP_DATA，TZ=Asia/Shanghai
 *   3. 用同一个 AUTH_SECRET 给 30 个人各签一张会话票据（和 createSession 一样的 HS256 + {sub, ims}），不走登录、不碰密码
 *   4. 单人基线：一个销售按顺序把每页开 15 次（前 3 次热身不算）
 *   5. 压测：30 人同时用，每人打开一页、停 1–3 秒再开下一页，持续 --duration 秒；
 *      每次随机挑一页，一半整页打开（HTML），一半站内切页（RSC，带 RSC: 1 头）；--rounds N 时连压 N 轮，各页 p50/p95/p99 取各轮中位数
 *   6. 各页 × 两种打开方式的 p50 / p95 / p99、出错数、服务端内存，写进 result.json 和 result.md
 *
 * 耗时口径：从发请求到响应体读完（服务端渲染 + 传输），本机回环，不含浏览器解析和水合。
 * 只用 <输出目录> 里新建的库，不碰正式库、不花钱（LLM_API_KEY 置空）。
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { 解析快照, 两组, 写入开关 } from "./switches-snapshot.mjs";
import { 收查询, 取最小, 出预算, 比预算, 比倍数, 倍数线 } from "./rowread.mjs";
import zlib from "node:zlib";
import { 机器探针, 单人中位, 机器系数, 有效线, 超线清单 } from "./gate-line.mjs";

const 仓库 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(仓库, "package.json"));
const { SignJWT } = require("jose");

const 参数 = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? [...a, [v.slice(2), arr[i + 1]?.startsWith("--") || arr[i + 1] === undefined ? "1" : arr[i + 1]]] : a), []));
const 开关快照 = 参数.switches ? 解析快照(fs.readFileSync(参数.switches, "utf8")) : null;
if (参数.dry) {
  if (!开关快照) throw new Error("--dry 要配 --switches <快照文件>");
  for (const g of 两组(开关快照)) console.log(`${g.名}：${Object.keys(g.值).length} 个开关，开 ${Object.values(g.值).filter(Boolean).length}，关 ${Object.values(g.值).filter((v) => !v).length}`);
  process.exit(0);
}
if (!参数.out) throw new Error("要 --out <输出目录>");
const 输出 = path.resolve(参数.out);
const SCALE = Number(参数.scale ?? 10);
const 时长 = Number(参数.duration ?? 180) * 1000;
const 端口 = Number(参数.port ?? 3570);
const 站 = `http://127.0.0.1:${端口}`;
const 库 = path.join(输出, "crm.db");
const 名单文件 = path.join(输出, "people.json");
const 种子文件 = path.join(输出, "seed.json");
const 加一组 = 参数.extra === "1";
const 密钥 = "perf-only-secret-not-used-anywhere-else-0123456789";
const 门槛 = Number(参数.limit ?? 200);
const 轮数 = Math.max(1, Number(参数.rounds ?? 1));
/* 四页（公海、渠道、设置、复盘沟通）的线。四页拦 = false 时只报不拦：超线只写进报告，不改红绿、不改退出码。
   线怎么来：CI 同规格（ubuntu-latest、--scale 1、3 轮取中位）量几次，取各页最大的 p95 再留约 1.5 倍余量、取整到 50 ms；
   在量到数之前先放 400（和 B 片线同值，占位，不是量出来的）。要拦：四页拦 改 true，并把 四页线 换成量到的值 */
const 四页拦 = false;
const 四页线 = { 公海: 400, 渠道: 400, 设置: 400, 复盘沟通: 400 };
const 等 = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(输出, { recursive: true });

const 环境 = {
  ...process.env,
  NODE_ENV: "production",
  DATABASE_URL: `file:${库}`,
  AUTH_SECRET: 密钥,
  CRM_ENTERPRISE: "1",
  COOKIE_SECURE: "false",
  TZ: "Asia/Shanghai",
  LLM_API_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1",
};
delete 环境.DESKTOP_DATA;
delete 环境.DESKTOP_LOCAL;

const 跑 = (cmd, args, env = 环境) => execFileSync(cmd, args, { cwd: 仓库, env, stdio: "inherit" });
const 秒表 = () => { const t = Date.now(); return () => +((Date.now() - t) / 1000).toFixed(1); };
const 结果 = { at: new Date().toISOString(), scale: SCALE, users: 30, durationSec: 时长 / 1000, node: process.version, platform: `${process.platform}-${process.arch}` };

/* ---------- 1. 库和数据 ---------- */
if (!参数["reuse-db"] || !fs.existsSync(库)) {
  for (const f of [库, `${库}-journal`, `${库}-wal`, `${库}-shm`, 种子文件]) fs.rmSync(f, { force: true });
  const 计 = 秒表();
  跑("npx", ["prisma", "db", "push", "--skip-generate"], { ...环境, NODE_ENV: "development" });
  跑("npx", ["tsx", "scripts/perf/enterprise-seed.ts"], { ...环境, NODE_ENV: "development", SCALE: String(SCALE), OUT: 名单文件, EXTRA: 加一组 ? "1" : "" });
  结果.seedSec = 计();
}
let 种子 = fs.existsSync(种子文件) ? JSON.parse(fs.readFileSync(种子文件, "utf8")) : { extra: false };
if (!!种子.extra !== 加一组) throw new Error(`${库} 是${种子.extra ? "加了一组" : "没加那组"}的数据，这次${加一组 ? "带了" : "没带"} --extra：去掉 --reuse-db 重造，或换个输出目录`);
结果.seed = 种子;
结果.dbMB = +(fs.statSync(库).size / 1048576).toFixed(1);
const 名单 = JSON.parse(fs.readFileSync(名单文件, "utf8"));
if (参数["prepare-only"]) {
  console.log(`库已造好：${库}（${结果.dbMB} MB）`);
  process.exit(0);
}

/* ---------- 2. 生产构建 + 启动 ---------- */
if (!参数["skip-build"]) {
  const 计 = 秒表();
  跑("npx", ["next", "build"]);
  结果.buildSec = 计();
}
let 服务 = null;
const 起服务 = async () => {
  服务 = spawn("npx", ["next", "start", "--port", String(端口)], { cwd: 仓库, env: 环境, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const 服务日志 = fs.createWriteStream(path.join(输出, "server.log"), { flags: "a" });
  服务.stdout.pipe(服务日志);
  服务.stderr.pipe(服务日志);
  for (let i = 0; ; i++) {
    if (i > 120) throw new Error("服务 60 秒没起来，看 server.log");
    try { if ((await fetch(`${站}/login`)).ok) break; } catch { /* 还没起来 */ }
    await 等(500);
  }
};
const 停服务 = async () => {
  if (!服务) return;
  try { process.kill(-服务.pid, "SIGTERM"); } catch { /* 已经退了 */ }
  for (let i = 0; i < 40; i++) { try { await fetch(`${站}/login`); await 等(250); } catch { break; } }
  服务 = null;
};
const 收尾 = () => { try { if (服务) process.kill(-服务.pid, "SIGTERM"); } catch { /* 已经退了 */ } };
process.on("exit", 收尾);
process.on("SIGINT", () => process.exit(130));

/* ---------- 3. 会话票据 ---------- */
const 钥 = new TextEncoder().encode(密钥);
for (const u of 名单) {
  u.cookie = `crm_session=${await new SignJWT({ sub: u.id, ims: Date.now() }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("7d").sign(钥)}`;
}

// 和 enterprise-seed.ts 造客户名的规则一样：第 i 位叫 姓[i % 20] + 名[(i * 7) % 20]，所以一共这 20 个全名
const 搜的名字 = Array.from({ length: 20 }, (_, k) => "王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗"[k] + ["伟", "芳", "娜", "敏", "静", "丽", "强", "磊", "军", "洋", "勇", "艳", "杰", "娟", "涛", "明", "超", "秀英", "霞", "平"][(k * 7) % 20]);
const 页面 = [
  { 名: "首页", 路径: () => "/dashboard" },
  { 名: "客户列表", 路径: () => "/customers" },
  // 搜一个人名（10-26 加）：种子里每个全名各 5000 位，走的是关键词那条整表 GLOB；只加这一页，前面几页照旧
  { 名: "客户搜索", 路径: () => `/customers?keyword=${encodeURIComponent(搜的名字[Math.floor(Math.random() * 搜的名字.length)])}` },
  { 名: "客户详情", 路径: (u) => `/customers/${u.customers[Math.floor(Math.random() * u.customers.length)]}` },
  { 名: "跟进计划", 路径: () => "/follow-ups/plans" },
];
// 补的四页（--pages4）：只给系统管理员打（这四页他看得最多）。复盘沟通 = 数据页的「沟通」页签，默认段 = 全部
const 页面4 = [
  { 名: "公海", 路径: () => "/pool" },
  { 名: "渠道", 路径: () => "/channels" },
  { 名: "设置", 路径: () => "/settings" },
  { 名: "复盘沟通", 路径: () => "/overview?tab=talk" },
];
const 方式 = ["HTML", "RSC"];
const 机器基准 = JSON.parse(fs.readFileSync(path.join(仓库, "scripts/perf/machine-ref.json"), "utf8"));

async function 开(u, 页, 法) {
  const p = 页.路径(u);
  const headers = { cookie: u.cookie };
  if (法 === "RSC") headers.RSC = "1";
  const t = performance.now();
  try {
    // Next 16 校验 _rsc：它得等于按 Next-Router-State-Tree 等头算出的哈希，对不上就 307 到对的地址（10-24 第一轮全红就是这个）。
    // 这里不带路由树头，哈希就是空串、_rsc 留空；服务端从根整棵树重出，比真实站内切页（只出变了的那段）更重，量出来偏保守
    const r = await fetch(`${站}${p}${法 === "RSC" ? (p.includes("?") ? "&_rsc=" : "?_rsc=") : ""}`, { headers, redirect: "manual" });
    const body = await r.arrayBuffer();
    const ms = performance.now() - t;
    // 被弹回登录页也算错：那说明票据没认，量的就不是这页了
    const ok = r.status === 200;
    return { ms, ok, status: r.status, kb: body.byteLength / 1024 };
  } catch (e) {
    return { ms: performance.now() - t, ok: false, status: String(e?.cause?.code ?? e) };
  }
}

const 分位 = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)].toFixed(1); };
const 汇总 = (样本) => ({ n: 样本.length, errors: 样本.filter((x) => !x.ok).length, p50: 分位(样本.map((x) => x.ms), 0.5), p95: 分位(样本.map((x) => x.ms), 0.95), p99: 分位(样本.map((x) => x.ms), 0.99), kb: 分位(样本.map((x) => x.kb ?? 0), 0.5) });

async function 量一轮() {
  const 结果 = {};
  /* 每人先把每页开一次：确认票据被认、页面都是 200，顺带把服务端热起来 */
  const 坏 = [];
  for (const u of 名单) for (const 页 of 页面) for (const 法 of 方式) {
    const r = await 开(u, 页, 法);
    if (!r.ok) 坏.push(`${u.id} ${页.名} ${法} → ${r.status}`);
  }
  if (坏.length) { console.error("热身有页面没打开：\n" + 坏.slice(0, 20).join("\n")); throw new Error("热身有页面没打开"); }

  /* ---------- 首屏 JS（--first-js） ---------- */
  if (参数["first-js"]) {
    const 表 = JSON.parse(fs.readFileSync(path.join(仓库, "scripts/perf/first-js-baseline.json"), "utf8"));
    const 老板 = 名单.find((u) => u.role === "ADMIN") ?? 名单[0];
    结果.firstJs = {};
    for (const [名, { path: p, login, baseKB, maxKB }] of Object.entries(表.pages)) {
      const r = await fetch(`${站}${p}`, { headers: login ? { cookie: 老板.cookie } : {}, redirect: "manual" });
      const html = await r.text();
      const 脚本 = [...new Set([...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")))];
      let 字节 = 0;
      for (const s of 脚本) 字节 += zlib.gzipSync(Buffer.from(await (await fetch(new URL(s, 站))).arrayBuffer()), { level: 6 }).length;
      const kb = +(字节 / 1024).toFixed(1);
      const 线 = Math.min(maxKB, +(baseKB * 1.1).toFixed(1));
      结果.firstJs[名] = { kb, scripts: 脚本.length, baseKB, maxKB, limitKB: 线, pass: r.status === 200 && 脚本.length > 0 && kb <= 线 };
    }
  }

  /* 机器探针（T-0726）：热身完、压测前量一次（服务已起、没有请求，只测这台机器当时的 CPU 速度；不跑任何业务代码） */
  结果.probeMs = [机器探针()];

  /* ---------- 4. 单人基线 ---------- */
  const 销售 = 名单.find((u) => u.role === "SALES");
  结果.single = {};
  for (const 页 of 页面) for (const 法 of 方式) {
    const 样本 = [];
    for (let i = 0; i < 15; i++) { const r = await 开(销售, 页, 法); if (i >= 3) 样本.push(r); }
    结果.single[`${页.名} ${法}`] = 汇总(样本);
  }

  /* ---------- 5. 30 人同时用 ---------- */
  const 内存 = [];
  const 量内存 = () => {
    try {
      const 表 = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
      const 子孙 = new Set([服务.pid]);
      for (let 变 = true; 变;) { 变 = false; for (const [pid, ppid] of 表) if (子孙.has(ppid) && !子孙.has(pid)) { 子孙.add(pid); 变 = true; } }
      内存.push(表.filter(([pid]) => 子孙.has(pid)).reduce((s, [, , rss]) => s + rss, 0) / 1024);
    } catch { /* 量不到就算了 */ }
  };
  const 内存表 = setInterval(量内存, 5000);
  const 各轮 = [];
  for (let 轮 = 0; 轮 < 轮数; 轮++) {
    const 这轮 = [];
    const 截止 = Date.now() + 时长;
    await Promise.all(名单.map(async (u) => {
      await 等(Math.random() * 2000);
      while (Date.now() < 截止) {
        const 页 = 页面[Math.floor(Math.random() * 页面.length)];
        const 法 = 方式[Math.floor(Math.random() * 2)];
        这轮.push({ ...(await 开(u, 页, 法)), 页: 页.名, 法, role: u.role });
        await 等(1000 + Math.random() * 2000);
      }
    }));
    各轮.push(这轮);
  }
  clearInterval(内存表);
  量内存();
  // 四页的数据在原来那几页量完（含内存）之后才补：先补会把原来会拦的那几条线一起带慢。同一份库只补一次；放在 org-seed 之后补（CI B 片先 --prepare-only、org-seed，再带 --pages4 --reuse-db 进来），所以 --prepare-only 时不补
  if (参数.pages4 && !参数["prepare-only"] && !种子.pages4) {
    const 计 = 秒表();
    跑("npx", ["tsx", "scripts/perf/enterprise-pages4-seed.ts"], { ...环境, NODE_ENV: "development", SCALE: String(SCALE), OUT: 名单文件 });
    结果.pages4SeedSec = 计();
    种子 = JSON.parse(fs.readFileSync(种子文件, "utf8"));
    结果.seed = 种子;
  }
  // 四页热身：只报不拦，打不开的不退出，下面压测时会记进 errors
  if (参数.pages4) {
    const 管 = 名单.find((u) => u.role === "ADMIN") ?? 名单[0];
    for (const 页 of 页面4) for (const 法 of 方式) {
      const r = await 开(管, 页, 法);
      if (!r.ok) console.error(`四页热身没打开：${页.名} ${法} → ${r.status}`);
    }
  }
  // 四页：30 人同时用，票据都是系统管理员的，只在这四页里随机挑；每轮 --duration 秒、连压 --rounds 轮，取各轮中位
  const 各轮4 = [];
  if (参数.pages4) {
    const 管 = 名单.find((u) => u.role === "ADMIN") ?? 名单[0];
    for (let 轮 = 0; 轮 < 轮数; 轮++) {
      const 这轮 = [];
      const 截止 = Date.now() + 时长;
      await Promise.all(名单.map(async () => {
        await 等(Math.random() * 2000);
        while (Date.now() < 截止) {
          const 页 = 页面4[Math.floor(Math.random() * 页面4.length)];
          const 法 = 方式[Math.floor(Math.random() * 2)];
          这轮.push({ ...(await 开(管, 页, 法)), 页: 页.名, 法 });
          await 等(1000 + Math.random() * 2000);
        }
      }));
      各轮4.push(这轮);
    }
  }
  const 样本 = 各轮.flat();

  // 次数、出错照全部轮加总；p50 / p95 / p99 取各轮的中位数（1 轮时就是那一轮），rounds 记各轮 p95
  const 中位 = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : null; };
  const 多轮汇总 = (挑) => {
    const 各 = 各轮.map((r) => 汇总(r.filter(挑)));
    return { ...汇总(样本.filter(挑)), p50: 中位(各.map((v) => v.p50)), p95: 中位(各.map((v) => v.p95)), p99: 中位(各.map((v) => v.p99)), rounds: 各.map((v) => v.p95) };
  };
  结果.rounds = 轮数;
  结果.load = { all: 多轮汇总(() => true), pages: {}, byRole: {} };
  for (const 页 of 页面) for (const 法 of 方式) 结果.load.pages[`${页.名} ${法}`] = 多轮汇总((x) => x.页 === 页.名 && x.法 === 法);
  for (const role of ["ADMIN", "MANAGER", "SALES"]) 结果.load.byRole[role] = 多轮汇总((x) => x.role === role);
  if (参数.pages4) {
    const 样本4 = 各轮4.flat();
    const 汇4 = (挑) => {
      const 各 = 各轮4.map((r) => 汇总(r.filter(挑)));
      return { ...汇总(样本4.filter(挑)), p50: 中位(各.map((v) => v.p50)), p95: 中位(各.map((v) => v.p95)), p99: 中位(各.map((v) => v.p99)), rounds: 各.map((v) => v.p95) };
    };
    结果.pages4 = { 拦: 四页拦, 线: 四页线, role: "ADMIN", seed: 种子.pages4Counts, pages: {}, byPage: {} };
    for (const 页 of 页面4) {
      for (const 法 of 方式) 结果.pages4.pages[`${页.名} ${法}`] = 汇4((x) => x.页 === 页.名 && x.法 === 法);
      // 一页取 HTML、RSC 里较大的 p95 和线比（保守）
      const p95 = Math.max(...方式.map((法) => 结果.pages4.pages[`${页.名} ${法}`].p95 ?? 0));
      结果.pages4.byPage[页.名] = { p95, limit: 四页线[页.名], over: p95 >= 四页线[页.名] };
    }
    结果.pages4.errors = 样本4.filter((x) => !x.ok).length;
    结果.pages4.errorsSample = 样本4.filter((x) => !x.ok).slice(0, 10).map((x) => `${x.页} ${x.法} → ${x.status}`);
  }
  结果.load.rps = +(样本.length / (时长 / 1000) / 轮数).toFixed(1);
  结果.serverRssMB = { max: 内存.length ? Math.round(Math.max(...内存)) : null, last: 内存.length ? Math.round(内存.at(-1)) : null };
  结果.errorsSample = 样本.filter((x) => !x.ok).slice(0, 10).map((x) => `${x.页} ${x.法} ${x.role} → ${x.status}`);
  结果.probeMs.push(机器探针()); // 压完再量一次，两次取小（偏保守）

  return 结果;
}

/* ---------- 读行数预算（--rows，T-0580）：量完就退出，不压测 ---------- */
if (参数.rows) {
  if (参数.pages4 && !种子.pages4) 跑("npx", ["tsx", "scripts/perf/enterprise-pages4-seed.ts"], { ...环境, NODE_ENV: "development", SCALE: String(SCALE), OUT: 名单文件 });
  const 日志 = path.join(输出, "rowread-sql.log");
  环境.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --require ${JSON.stringify(path.join(仓库, "scripts/perf/rowread-hook.cjs"))}`.trim();
  环境.ROWREAD_LOG = 日志;
  await 起服务();
  const 管 = 名单.find((u) => u.role === "ADMIN") ?? 名单[0];
  const 客户 = 名单.find((u) => u.customers?.length)?.customers[0];
  // 网址固定下来（压测那套是随机挑的），两次量的才是同一件事
  const 固定 = { 客户搜索: `/customers?keyword=${encodeURIComponent(搜的名字[0])}`, 客户详情: `/customers/${客户}` };
  const 量的页 = [...页面, ...(参数.pages4 ? 页面4 : [])].map((页) => (固定[页.名] ? { 名: 页.名, 路径: () => 固定[页.名] } : 页));
  const 收 = await 收查询(量的页, (页) => 开(管, 页, "HTML"), 日志);
  await 停服务();
  const 页 = 取最小(库, 收);
  fs.rmSync(日志, { force: true });
  const 预算文件 = path.join(仓库, "scripts/perf/rowread-budget.json");
  if (参数["rows-write-budget"]) fs.writeFileSync(预算文件, `${JSON.stringify(出预算(页, SCALE), null, 2)}\n`);
  const 问题 = 比预算(页, JSON.parse(fs.readFileSync(预算文件, "utf8")), SCALE);
  let 量级 = null;
  if (参数["rows-base"]) {
    const 小 = JSON.parse(fs.readFileSync(参数["rows-base"], "utf8"));
    量级 = { 小倍数: 小.scale, 大倍数: SCALE, ...比倍数(小.pages, 页) };
  }
  fs.writeFileSync(path.join(输出, "rows.json"), JSON.stringify({ scale: SCALE, pages: 页, over: 问题, growth: 量级 }, null, 2));
  console.log(["读行数（每页 3 次取最小）：", ...Object.entries(页).map(([k, v]) => `  ${k}：${v.rows ?? "-"}${v.缺 ? `（有 ${v.缺} 句这台机器读不了，没算进来）` : ""}`)].join("\n"));
  console.log(问题.length ? `读行数预算没过（${process.env.ROWS_GATE === "1" ? "拦" : "只报不拦"}）：\n  ${问题.join("\n  ")}` : "读行数预算：全部在上限内");
  if (量级) {
    console.log(`量级对比（${量级.小倍数} → ${量级.大倍数} 倍数据，超过 ${倍数线} 倍的）：${量级.超.length ? "" : "没有"}`);
    for (const x of 量级.超) console.log(`  ${x.页}：${x.小} → ${x.大}，${x.倍} 倍`);
    if (量级.没比.length) console.log(`  没比成：${量级.没比.join("、")}`);
  }
  process.exit(process.env.ROWS_GATE === "1" && 问题.length ? 1 : 0);
}

const 组 = 开关快照 ? 两组(开关快照) : [{ 名: null, 值: null }];
const 各组 = [];
for (const g of 组) {
  if (g.值) { await 停服务(); await 写入开关(库, g.值); console.log(`开关组「${g.名}」已写入 ${Object.keys(g.值).length} 个键，重启服务`); }
  if (!服务) await 起服务();
  const r = await 量一轮();
  各组.push({ 名: g.名, ...r });
}
Object.assign(结果, 各组[0]);
结果.seed = 种子;
if (开关快照) 结果.switches = 各组.map((g) => ({ 名: g.名, single: g.single, load: g.load, serverRssMB: g.serverRssMB }));

结果.machine = 机器系数({ 探针: 结果.probeMs, 单人: 单人中位(结果.single), 基准: 机器基准 });
const 有效门槛 = 有效线(门槛, 结果.machine.factor);
结果.limitMs = 门槛;
结果.effectiveLimitMs = 有效门槛;
const 超 = 超线清单(结果.load.pages, 有效门槛);
const 包超 = Object.entries(结果.firstJs ?? {}).filter(([, v]) => !v.pass).map(([k, v]) => `${k} 首屏 JS ${v.kb} KB（线 ${v.limitKB}）`);
超.push(...包超);
// 四页：只报不拦时，超线和出错只写进 over4 和报告，不进 超、不改 pass
const 超4 = 结果.pages4 ? Object.entries(结果.pages4.byPage).filter(([, v]) => v.over).map(([k, v]) => `${k} p95 ${v.p95} ms（线 ${v.limit}）`) : [];
if (结果.pages4 && 结果.pages4.errors) 超4.push(`四页出错 ${结果.pages4.errors} 次：${结果.pages4.errorsSample.join("；")}`);
结果.over4 = 超4;
if (四页拦) 超.push(...超4);
结果.pass = 超.length === 0 && 结果.load.all.errors === 0;
结果.over = 超;
fs.writeFileSync(path.join(输出, "result.json"), JSON.stringify(结果, null, 2));

/* ---------- 6. 报告 ---------- */
const 行 = (k, v) => `| ${k} | ${v.n} | ${v.p50} | **${v.p95}** | ${v.p99} | ${v.errors} | ${Math.round(v.kb)} |`;
const 压测行 = (k, v) => 行(k, v) + (轮数 > 1 ? ` ${v.rounds.join(" / ")} |` : "");
const md = [
  `# 企业版压测：30 人 × ${SCALE} 倍数据`,
  "",
  `${结果.at}，${结果.platform}，Node ${结果.node}。数据：${种子.extra ? "原来那些 + 加的一组（逾期跟进计划，--extra）" : "原来那些（不带 --extra）"}${种子.plans ? `，跟进计划 ${种子.plans} 条` : ""}。库 ${结果.dbMB} MB；压测 ${时长 / 1000} 秒${轮数 > 1 ? ` × ${轮数} 轮` : ""}，${结果.load.rps} 次/秒；服务端内存峰值 ${结果.serverRssMB.max} MB。`,
  "",
  `**裁判：各页 p95${轮数 > 1 ? `（${轮数} 轮取中位）` : ""} < ${有效门槛} ms 且没有出错 → ${结果.pass ? "绿" : "红"}**${超.length ? `（超了：${超.join("；")}）` : ""}${结果.load.all.errors ? `（出错 ${结果.load.all.errors} 次：${结果.errorsSample.join("；")}）` : ""}`,
  "",
  `机器系数：**${结果.machine.factor}**（线 ${门槛} → 有效线 ${有效门槛} ms）。探针 ${结果.machine.probeMs ?? "-"} ms（两次取小；快机基准 ${机器基准.probeRefMs || "未填"}）→ ${结果.machine.probeFactor}；单人基线中位 ${结果.machine.singleMs ?? "-"} ms（快机基准 ${机器基准.singleRefMs || "未填"}）→ ${结果.machine.singleFactor}；上限 ${结果.machine.maxFactor}。${结果.machine.note}`,
  "",
  `## 30 人同时用（ms，响应体读完为止${轮数 > 1 ? `；次数、出错是 ${轮数} 轮加总，p50 / p95 / p99 是各轮中位数` : ""}）`,
  "",
  `| 页面 | 次数 | p50 | p95 | p99 | 出错 | 大小 KB |${轮数 > 1 ? " 各轮 p95 |" : ""}`,
  `|---|---|---|---|---|---|---|${轮数 > 1 ? "---|" : ""}`,
  ...Object.entries(结果.load.pages).map(([k, v]) => 压测行(k, v)),
  压测行("合计", 结果.load.all),
  "",
  "按角色：" + Object.entries(结果.load.byRole).map(([k, v]) => `${k} p95 ${v.p95} ms（${v.n} 次）`).join("；"),
  "",
  ...(结果.pages4 ? [
    `## 补的四页（系统管理员票据，30 人同时打；${四页拦 ? "拦" : "只报不拦"}）`,
    "",
    `数据：${Object.entries(结果.pages4.seed ?? {}).map(([k, v]) => `${k} ${v}`).join("，")}`,
    "",
    "| 页面 | 次数 | p50 | p95 | p99 | 出错 | 大小 KB |" + (轮数 > 1 ? " 各轮 p95 |" : ""),
    "|---|---|---|---|---|---|---|" + (轮数 > 1 ? "---|" : ""),
    ...Object.entries(结果.pages4.pages).map(([k, v]) => 压测行(k, v)),
    "",
    `线：${Object.entries(结果.pages4.byPage).map(([k, v]) => `${k} ${v.p95} / ${v.limit} ms${v.over ? "（超）" : ""}`).join("；")}${超4.length ? `。${四页拦 ? "超了" : "只报不拦，超了"}：${超4.join("；")}` : ""}`,
    "",
  ] : []),
  ...(结果.firstJs ? [
    "## 首屏 JS（gzip -6，HTML 里全部 script 求和）",
    "",
    "| 页面 | script 数 | KB | 基线 KB | 线 KB（上限与基线 +10% 取小） | |",
    "|---|---|---|---|---|---|",
    ...Object.entries(结果.firstJs).map(([k, v]) => `| ${k} | ${v.scripts} | **${v.kb}** | ${v.baseKB} | ${v.limitKB} | ${v.pass ? "绿" : "红"} |`),
    "",
  ] : []),
  "## 单人基线（一个销售顺序打开，每页 12 次）",
  "",
  "| 页面 | 次数 | p50 | p95 | p99 | 出错 | 大小 KB |",
  "|---|---|---|---|---|---|---|",
  ...Object.entries(结果.single).map(([k, v]) => 行(k, v)),
  "",
].join("\n");
let 对照 = "";
if (开关快照) {
  const [甲, 乙] = 各组;
  对照 = ["", `## 开关态对照（T-0607：${甲.名} ${Object.values(两组(开关快照)[0].值).filter(Boolean).length} 开 / ${乙.名} 全 false，共 ${Object.keys(开关快照).length} 个开关；ms）`, "", `| 页面 | ${甲.名} p50 | ${甲.名} p95 | ${乙.名} p50 | ${乙.名} p95 | p95 差（${甲.名}-${乙.名}） |`, "|---|---|---|---|---|---|",
    ...Object.keys(甲.load.pages).map((k) => { const a = 甲.load.pages[k], b = 乙.load.pages[k]; return `| ${k} | ${a.p50} | ${a.p95} | ${b.p50} | ${b.p95} | ${a.p95 != null && b.p95 != null ? +(a.p95 - b.p95).toFixed(1) : "-"} |`; }),
    `| 合计 | ${甲.load.all.p50} | ${甲.load.all.p95} | ${乙.load.all.p50} | ${乙.load.all.p95} | ${+(甲.load.all.p95 - 乙.load.all.p95).toFixed(1)} |`, ""].join("\n");
}
fs.writeFileSync(path.join(输出, "result.md"), md + 对照);
if (对照) console.log(对照);
console.log(md);
if (process.env.GATE === "1" && !结果.pass) process.exit(1);
process.exit(0);
