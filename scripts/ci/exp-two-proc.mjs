#!/usr/bin/env node
/**
 * 两进程试验（只在 exp/two-proc-unit 分支用，不进主干）：同一片单测，现行（一个 vitest）和两进程各跑一台机器，比墙钟和结果。
 *
 *   node scripts/ci/exp-two-proc.mjs run <single|two> <第几片> <共几片> <第几轮>
 *   node scripts/ci/exp-two-proc.mjs selftest <共几片>      # 只核分文件：甲 + 乙 + 串行 = 原清单，不跑测试
 *
 * 两进程：仓库另拷一份（node_modules 用硬链接，其余真拷，库和生成物都不共用），两边各建各的 prisma/test.db、各给 TMPDIR；
 * 文件按 exp-two-proc-timing.json 对半；exp-two-proc-serial.txt 里的留到两边都跑完再单独跑。墙钟从拷目录前算起。
 * ci.yml 的单测 12 片也走 run two（第 4 项），文件清单从 UNIT_FILES 传进来；任一进程红、没跑完、没出报告、文件对不上，这片就红，并写明是哪个进程。
 * EXP2P 开头的 JSON 给 exp-two-proc-summary.mjs 读。
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { 分片 } from "./unit-shards.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const 秒表 = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/ci/exp-two-proc-timing.json"), "utf8")).秒;
const 串行名单 = fs
  .readFileSync(path.join(ROOT, "scripts/ci/exp-two-proc-serial.txt"), "utf8")
  .split("\n")
  .map((x) => x.trim())
  .filter((x) => x && !x.startsWith("#"));

/** 这片的原清单，和 ci.yml 同一条命令出 */
export function 原清单(片, 共) {
  return execFileSync("node", ["scripts/ci/unit-shards.mjs", String(片), String(共)], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    .trim()
    .split(/\s+/);
}

export function 分两半(文件们, 表, 名单) {
  const 要串 = new Set(名单);
  const 串行 = 文件们.filter((f) => 要串.has(f));
  const [甲, 乙] = 分片(文件们.filter((f) => !要串.has(f)), 表, 2);
  const 估串 = 串行.length ? 分片(串行, 表, 1)[0].秒 : 0;
  return { 甲: 甲.文件, 乙: 乙.文件, 串行, 估: [甲.秒, 乙.秒, 估串].map(Math.round) };
}

/** 三份合起来必须等于原清单，一份不多一份不少 */
export function 核对(原, { 甲, 乙, 串行 }) {
  const 合 = [...甲, ...乙, ...串行].sort();
  if (new Set(合).size !== 合.length) throw new Error("分文件有重复");
  if (JSON.stringify(合) !== JSON.stringify([...原].sort())) throw new Error("三份合起来不等于原清单");
  if (!甲.length || !乙.length) throw new Error("有一半是空的");
}

/** 上限到了就连同它起的子进程一起停，不让一个卡住的进程把整片拖到作业超时、连记录都没有 */
function 起一份(名, 目录, 文件们, { 根, 临时, 命令, 上限秒 }) {
  if (临时) fs.mkdirSync(临时, { recursive: true });
  const 出 = path.join(根, "test-results", `exp2p-${名}.json`);
  const 日志 = path.join(根, "test-results", `exp2p-${名}.log`);
  fs.rmSync(出, { force: true });
  const fd = fs.openSync(日志, "w");
  const 起 = Date.now();
  return new Promise((好) => {
    const p = spawn(命令[0], [...命令.slice(1), "run", ...文件们, "--passWithNoTests", "--reporter=dot", "--reporter=json", `--outputFile.json=${出}`], {
      cwd: 目录,
      env: { ...process.env, PWD: 目录, ...(临时 ? { TMPDIR: 临时 } : {}) },
      stdio: ["ignore", fd, fd],
      detached: true,
    });
    let 收过 = false;
    let 超时 = false;
    const 钟 = setTimeout(() => {
      超时 = true;
      try { process.kill(-p.pid, "SIGKILL"); } catch { /* 刚好自己退了 */ }
    }, 上限秒 * 1000);
    const 收 = (退出码) => {
      if (收过) return;
      收过 = true;
      clearTimeout(钟);
      fs.closeSync(fd);
      好({ 名, 目录, 文件们, 出, 日志, 退出码: 超时 ? `超过 ${上限秒} 秒没跑完，已停` : 退出码, 秒: (Date.now() - 起) / 1000 });
    };
    p.on("error", () => 收(127));
    p.on("close", (码, 信号) => 收(码 ?? `信号 ${信号}`));
  });
}

function 读结果(份) {
  const r = { 跑了: [], 通过: 0, 跳过: 0, 失败: 0, 红文件: [], 红用例: [], 明细: [] };
  let 报告;
  try {
    报告 = JSON.parse(fs.readFileSync(份.出, "utf8")).testResults;
  } catch {
    return { ...r, 没报告: true }; // 没写出来，或写了一半
  }
  for (const t of 报告) {
    const f = path.relative(份.目录, t.name).split(path.sep).join("/");
    r.跑了.push(f);
    r.明细.push({ ...t, name: f });
    let 红 = t.status === "failed";
    for (const a of t.assertionResults) {
      if (a.status === "passed") r.通过++;
      else if (a.status === "failed") {
        r.失败++;
        红 = true;
        r.红用例.push(`${f} > ${a.fullName ?? a.title}`);
      } else r.跳过++;
    }
    if (红) r.红文件.push(f);
  }
  return r;
}

/** 逐个进程说清为什么红；空数组 = 这片绿 */
export function 找红因(份们, 果, 方式, 两库分开) {
  const 红 = [];
  份们.forEach((份, i) => {
    const r = 果[i];
    if (份.退出码 !== 0) 红.push(`${份.名}：退出码 ${份.退出码}`);
    for (const x of r.红用例) 红.push(`${份.名}：${x}`);
    for (const f of r.红文件) if (!r.红用例.some((x) => x.startsWith(`${f} > `))) 红.push(`${份.名}：${f} 整份没跑起来`);
    if (r.没报告) {
      红.push(`${份.名}：没有产出结果`);
      return;
    }
    const 该 = new Set(份.文件们);
    const 有 = new Set(r.跑了);
    const 少 = 份.文件们.filter((f) => !有.has(f));
    const 多 = r.跑了.filter((f) => !该.has(f));
    if (少.length || 多.length || 有.size !== r.跑了.length) 红.push(`${份.名}：该跑 ${份.文件们.length} 份、实际 ${r.跑了.length} 份；少 ${少.join(" ") || "无"}；多 ${多.join(" ") || "无"}`);
  });
  if (方式 === "two" && 两库分开 !== true) 红.push("甲、乙没有各用一个测试库");
  return 红;
}

function 已用内存MB() {
  if (!fs.existsSync("/proc/meminfo")) return { 用: 0, 换: 0 }; // 本机（macOS）跑用例时没有
  const m = Object.fromEntries([...fs.readFileSync("/proc/meminfo", "utf8").matchAll(/^(\w+):\s+(\d+)/gm)].map((x) => [x[1], Number(x[2])]));
  return { 用: Math.round((m.MemTotal - m.MemAvailable) / 1024), 换: Math.round((m.SwapTotal - m.SwapFree) / 1024) };
}

/** 哪次跑、哪种机器：同一对只认同一次里的；GitHub 会混着给不同型号的处理器，算分要按型号分开看 */
export function 机器(cpus = os.cpus()) {
  return {
    跑次: `${process.env.GITHUB_RUN_ID ?? ""}#${process.env.GITHUB_RUN_ATTEMPT ?? ""}`,
    处理器型号: cpus[0]?.model?.trim() || "未知",
  };
}

function 拷一份(根) {
  // 末级目录名和原来一样，免得有用例看目录名
  const 新 = path.join(path.dirname(根), "exp2p-second", path.basename(根));
  fs.mkdirSync(新, { recursive: true });
  const 其余 = fs.readdirSync(根).filter((x) => x !== "node_modules" && x !== "test-results");
  execFileSync("cp", ["-a", ...其余.map((x) => path.join(根, x)), 新], { stdio: "inherit" });
  execFileSync("cp", ["-al", path.join(根, "node_modules"), 新], { stdio: "inherit" });
  return 新;
}

/** 日志里先给 vitest 的失败段；找不到就给末尾 */
function 失败段(日志) {
  const 行 = fs.readFileSync(日志, "utf8").split("\n");
  const i = 行.findIndex((x) => /Failed (Suites|Tests) \d+/.test(x));
  return (i < 0 ? 行.slice(-200) : 行.slice(i, i + 400)).join("\n");
}

/** 跑完返回 { 绿, 红因, 记录 }；命令、根、临时根只有用例会换 */
export async function 跑一片({ 方式, 片, 轮, 原, 根 = ROOT, 命令 = ["npx", "vitest"], 临时根 = "/tmp", 上限秒 = 45 * 60 }) {
  fs.mkdirSync(path.join(根, "test-results"), { recursive: true });
  const 峰 = { 用: 0, 换: 0 };
  const 采 = () => {
    const x = 已用内存MB();
    峰.用 = Math.max(峰.用, x.用);
    峰.换 = Math.max(峰.换, x.换);
  };
  采();
  const 表 = setInterval(采, 2000);
  const 起 = Date.now();
  const 份们 = [];
  let 拷秒 = 0;
  let 两库分开 = null;
  const 选 = (临时) => ({ 根, 临时, 命令, 上限秒 });
  const [甲临时, 乙临时] = ["exp2p-a", "exp2p-b"].map((x) => path.join(临时根, x));
  if (方式 === "single") {
    份们.push(await 起一份("现行", 根, 原, 选(null)));
  } else {
    const 分 = 分两半(原, 秒表, 串行名单);
    核对(原, 分);
    console.log(`分文件：甲 ${分.甲.length}、乙 ${分.乙.length}、串行 ${分.串行.length}，估秒 ${分.估.join(" / ")}`);
    const 新 = 拷一份(根);
    拷秒 = (Date.now() - 起) / 1000;
    份们.push(...(await Promise.all([起一份("甲", 根, 分.甲, 选(甲临时)), 起一份("乙", 新, 分.乙, 选(乙临时))])));
    const 号 = (d) => fs.statSync(path.join(d, "prisma/test.db"), { throwIfNoEntry: false })?.ino ?? null;
    两库分开 = 号(根) !== null && 号(新) !== null && 号(根) !== 号(新);
    if (分.串行.length) 份们.push(await 起一份("串行", 根, 分.串行, 选(甲临时)));
  }
  const 墙钟秒 = (Date.now() - 起) / 1000;
  clearInterval(表);

  const 果 = 份们.map(读结果);
  const 加 = (k) => 果.reduce((s, r) => s + r[k], 0);
  const 跑了 = 果.flatMap((r) => r.跑了).sort();
  const 记录 = {
    提交: process.env.GITHUB_SHA ?? "",
    ...机器(),
    轮: Number(轮),
    片: Number(片),
    方式,
    墙钟秒: Math.round(墙钟秒 * 10) / 10,
    拷目录秒: Math.round(拷秒 * 10) / 10,
    各份秒: Object.fromEntries(份们.map((x) => [x.名, Math.round(x.秒)])),
    退出码: Object.fromEntries(份们.map((x) => [x.名, x.退出码])),
    文件数: 跑了.length,
    文件指纹: createHash("sha256").update(跑了.join("\n")).digest("hex").slice(0, 16),
    清单一致: JSON.stringify(跑了) === JSON.stringify([...原].sort()),
    通过: 加("通过"),
    跳过: 加("跳过"),
    失败: 加("失败"),
    红文件: 果.flatMap((r) => r.红文件).sort(),
    没报告: 份们.filter((_, i) => 果[i].没报告).map((x) => x.名),
    两库分开,
    核数: os.availableParallelism(),
    总内存MB: Math.round(os.totalmem() / 1024 / 1024),
    内存峰值MB: 峰.用,
    交换峰值MB: 峰.换,
  };
  // 合成一份逐文件耗时，ci.yml 后面「最慢的 20 个」和留档照旧读这个名字
  const 明细 = 果.flatMap((r) => r.明细).map((t) => ({ ...t, name: path.join(根, t.name) }));
  fs.writeFileSync(path.join(根, "test-results", `vitest-timing-${片}.json`), JSON.stringify({ testResults: 明细 }));

  const 红因 = 找红因(份们, 果, 方式, 两库分开);
  if (!红因.length && !记录.清单一致) 红因.push("各进程合起来的文件和这片原清单对不上");
  for (const x of 份们) {
    if (!红因.some((y) => y.startsWith(`${x.名}：`))) continue;
    console.log(`---- ${x.名} 退出码 ${x.退出码}，日志 ----`);
    console.log(失败段(x.日志));
  }
  console.log(`第 ${轮} 轮 片 ${片} ${方式}：文件 ${记录.文件数}，通过 ${记录.通过}，跳过 ${记录.跳过}，失败 ${记录.失败}；墙钟 ${记录.墙钟秒} 秒（拷目录 ${记录.拷目录秒}）；各份秒 ${JSON.stringify(记录.各份秒)}；${记录.核数} 核 ${记录.处理器型号}；内存峰值 ${峰.用} / ${记录.总内存MB} MB`);
  console.log(`EXP2P ${JSON.stringify(记录)}`);
  console.log(红因.length ? `这片红，${红因.length} 处：\n${红因.map((x) => `  红 ${x}`).join("\n")}` : "这片绿：各进程都跑完，文件数对得上");
  return { 绿: !红因.length, 红因, 记录 };
}

function 自测(共) {
  const 见过 = [];
  for (let i = 1; i <= 共; i++) {
    const 原 = 原清单(i, 共);
    const 分 = 分两半(原, 秒表, 串行名单);
    核对(原, 分);
    见过.push(...原);
    console.log(`片 ${i}/${共}：原 ${原.length} = 甲 ${分.甲.length} + 乙 ${分.乙.length} + 串行 ${分.串行.length}；估秒 ${分.估.join(" / ")}`);
  }
  const 不在 = 串行名单.filter((f) => !见过.includes(f));
  if (不在.length) throw new Error(`串行名单里有不存在的文件：${不在.join(" ")}`);
  if (new Set(串行名单).size !== 串行名单.length) throw new Error("串行名单有重复");
  // 反例：少一份、重一份都要拦得住
  const 原 = 原清单(1, 共);
  const 分 = 分两半(原, 秒表, 串行名单);
  for (const 坏 of [{ ...分, 甲: 分.甲.slice(1) }, { ...分, 乙: [...分.乙, 分.甲[0]] }]) {
    let 拦了 = false;
    try { 核对(原, 坏); } catch { 拦了 = true; }
    if (!拦了) throw new Error("核对拦不住坏的分法");
  }
  if (机器([{ model: " 甲型 " }, { model: "乙型" }]).处理器型号 !== "甲型" || 机器([]).处理器型号 !== "未知") throw new Error("处理器型号没记对");
  console.log(`自测过：${共} 片合计 ${见过.length} 个文件，串行名单 ${串行名单.length} 份都在`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [命令, ...参] = process.argv.slice(2);
  if (命令 === "selftest") 自测(Number(参[0] ?? 12));
  else if (命令 === "run" && ["single", "two"].includes(参[0]) && 参.length === 4) {
    const [方式, 片, 共, 轮] = 参;
    const 原 = process.env.UNIT_FILES?.trim() ? process.env.UNIT_FILES.trim().split(/\s+/) : 原清单(片, 共);
    process.exitCode = (await 跑一片({ 方式, 片, 轮, 原 })).绿 ? 0 : 1;
  }
  else {
    console.error("用法：exp-two-proc.mjs run <single|two> <第几片> <共几片> <第几轮> | selftest <共几片>");
    process.exitCode = 2;
  }
}
