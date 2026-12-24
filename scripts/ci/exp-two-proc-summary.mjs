#!/usr/bin/env node
/**
 * 两进程试验算分：从 GitHub 作业日志读 EXP2P 记录，四个过线数直接给「过 / 不过」。
 *
 *   node scripts/ci/exp-two-proc-summary.mjs <试验 run id> [--full <12 片两进程真跑一次的整套 CI run id>]
 *   node scripts/ci/exp-two-proc-summary.mjs --records <文件>     # 自测用：一行一条 JSON
 *
 * 退出码：四个都过 0；有不过 1；前三个过、第四个还没跑 3；读不到 / 用法错 2。
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const 库 = "BeckY824/daedalus-enterprise";
const [片们, 轮们] = [[4, 7, 3], [1, 2, 3]];
const gh = (p) => execFileSync("gh", ["api", p], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
function 停(话) {
  console.error(话);
  process.exit(2);
}

function 取run(id) {
  const run = JSON.parse(gh(`repos/${库}/actions/runs/${id}`));
  if (run.status !== "completed") 停(`run ${id} 还没跑完（${run.status}）`);
  // 重跑会把红的那次盖掉，不认
  if (run.run_attempt !== 1) 停(`run ${id} 重跑过（第 ${run.run_attempt} 次），红的可能被盖掉，不算分`);
  const jobs = [];
  for (let p = 1; ; p++) {
    const 页 = JSON.parse(gh(`repos/${库}/actions/runs/${id}/jobs?per_page=100&page=${p}`));
    jobs.push(...页.jobs);
    if (jobs.length >= 页.total_count || !页.jobs.length) break;
  }
  return { run, jobs };
}

const 参 = process.argv.slice(2);
const 取参 = (名) => {
  const i = 参.indexOf(名);
  if (i < 0) return null;
  const [, 值] = 参.splice(i, 2);
  return 值 ?? 停(`${名} 后面要跟值`);
};
const 记录文件 = 取参("--records");
const 整套 = 取参("--full");
let 记录 = [];
if (记录文件) 记录 = fs.readFileSync(记录文件, "utf8").trim().split("\n").map((x) => JSON.parse(x));
else {
  if (!/^\d+$/.test(参[0] ?? "")) 停("用法：exp-two-proc-summary.mjs <试验 run id> [--full <整套 run id>]");
  for (const j of 取run(参[0]).jobs) {
    // 日志每行前有时刻；脚本原文不会回显成「EXP2P {」开头的行
    const m = gh(`repos/${库}/actions/jobs/${j.id}/logs`).match(/^\S+ EXP2P (\{.*\})\r?$/m);
    if (m) 记录.push(JSON.parse(m[1]));
    else console.log(`！没有记录：${j.name}（${j.conclusion}）`);
  }
}

const 绿 = (r) => Object.values(r.退出码).every((x) => x === 0) && !r.红文件.length && !r.没报告.length;
const 中位 = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
if (new Set(记录.map((r) => r.提交)).size > 1) 停("记录来自不同提交，不能一起算");

const 比 = [];
const 数不同 = [];
const 新红 = [];
let 缺 = 0;
for (const 轮 of 轮们) for (const 片 of 片们) {
  const 找 = (方式) => 记录.filter((r) => r.轮 === 轮 && r.片 === 片 && r.方式 === 方式);
  const [[现, ...多1], [两, ...多2]] = [找("single"), 找("two")];
  const 名 = `第${轮}轮片${片}`;
  if (!现 || !两 || 多1.length || 多2.length) {
    缺++;
    console.log(`${名}：记录不齐（现行 ${现 ? 1 + 多1.length : 0}、两进程 ${两 ? 1 + 多2.length : 0}）`);
    continue;
  }
  const 率 = 两.墙钟秒 / 现.墙钟秒;
  比.push(率);
  const 差 = ["文件数", "文件指纹", "通过", "跳过"].filter((k) => 现[k] !== 两[k]);
  if (差.length || !现.清单一致 || !两.清单一致) 数不同.push(`${名}（${差.map((k) => `${k} ${现[k]}→${两[k]}`).join("，") || "跑的文件和清单对不上"}）`);
  // 比「台次」更严一点：现行也红、但两进程多红了别的文件，也算
  const 多红 = 两.红文件.filter((f) => !现.红文件.includes(f));
  if ((绿(现) && !绿(两)) || 多红.length || 两.两库分开 !== true) 新红.push(`${名}（${多红.join(" ") || `退出码 ${JSON.stringify(两.退出码)}，两库分开 ${两.两库分开}`}）`);
  console.log(`${名}：现行 ${现.墙钟秒} 秒${绿(现) ? "" : "（红）"}，两进程 ${两.墙钟秒} 秒${绿(两) ? "" : "（红）"}，比 ${率.toFixed(3)}；文件 ${现.文件数}/${两.文件数} 通过 ${现.通过}/${两.通过} 跳过 ${现.跳过}/${两.跳过}；内存峰值 ${现.内存峰值MB}/${两.内存峰值MB} MB，交换 ${两.交换峰值MB} MB，${两.核数} 核；各份秒 ${JSON.stringify(两.各份秒)}，拷目录 ${两.拷目录秒}`);
}

const 判 = (过, 名, 细) => (console.log(`${过 === null ? "未测" : 过 ? "过　" : "不过"}｜${名}｜${细}`), 过);
console.log("");
const 齐 = 缺 === 0;
const 中 = 比.length ? 中位(比) : NaN;
const 果 = [
  判(齐 && 中 <= 0.7, "1 时长比中位 ≤ 0.70", `${中.toFixed(3)}（${比.length}/9 对）`),
  判(齐 && !数不同.length, "2 文件数、通过数、跳过数一致", 数不同.join("；") || (齐 ? "9 对都一致" : `缺 ${缺} 对`)),
  判(齐 && !新红.length, "3 现行绿而两进程红 = 0", 新红.join("；") || (齐 ? "0" : `缺 ${缺} 对`)),
];
if (!整套) 果.push(判(null, "4 整套 ≤ 25 分", "要先把 12 片换成两进程真跑一次，再带 --full <run id>"));
else {
  const { run, jobs } = 取run(整套);
  const 重测 = (j) => j.name === "速度闸门 B 重测" && j.conclusion !== "skipped";
  // 重测真跑了时，等它的两个汇总任务也不算；没重测就全算
  const 不算 = jobs.some(重测) ? (j) => 重测(j) || j.name === "E2E" || j.name === "耗时" : () => false;
  const 末 = Math.max(...jobs.filter((j) => j.conclusion !== "skipped" && !不算(j)).map((j) => Date.parse(j.completed_at)));
  const 分 = (末 - Date.parse(run.created_at)) / 60000;
  const 片数 = jobs.filter((j) => /^单元测试 \d+\/12$/.test(j.name)).length;
  果.push(判(run.conclusion === "success" && 片数 === 12 && 分 <= 25, "4 整套 ≤ 25 分（不算速度闸门重测）", `${分.toFixed(1)} 分，结论 ${run.conclusion}，单测 ${片数} 片，提交 ${run.head_sha.slice(0, 10)}`));
}
const 总 = 果.includes(false) ? "不过" : 果.includes(null) ? "前三个过，第四个还没测" : "四个都过";
console.log(`\n结论：${总}`);
process.exitCode = 果.includes(false) ? 1 : 果.includes(null) ? 3 : 0;
