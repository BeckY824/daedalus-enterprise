#!/usr/bin/env node
/**
 * 两进程试验算分：从 GitHub 作业日志读 EXP2P 记录，四个过线数直接给「过 / 不过 / 没测够」。
 *
 *   node scripts/ci/exp-two-proc-summary.mjs <试验 run id>… [--full <整套 run id>,<整套 run id>,<整套 run id>]
 *   node scripts/ci/exp-two-proc-summary.mjs --records <文件>     # 一行一条 JSON，离线算
 *   node scripts/ci/exp-two-proc-summary.mjs selftest            # 假记录核算分规则，不连网
 *
 * 现行不绿的那一对不算数，要整对补跑：在 GitHub 上把那次 run 全部重跑（Re-run all jobs，提交不变）。
 * 每次重跑的记录都读进来一起算，前一次两进程红过的不会被盖掉；同一对只认同一次里的两台。
 * --full：12 片都换成两进程的整套 CI，要 3 个不同的 run id。
 *
 * 退出码：四个都过 0；有不过 1；没有不过但没测够 3；读不到 / 用法错 2。
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const 库 = "BeckY824/daedalus-enterprise";
const [片们, 轮们] = [[4, 7, 3], [1, 2, 3]];
const [要几对, 要几次整套, 单测片数] = [片们.length * 轮们.length, 3, 12];
const 停 = (话) => {
  throw Object.assign(new Error(话), { 停: true });
};

// ---------- 算分（不连网，自测直接喂假记录） ----------

/** 两进程、现行同一把尺：每个进程退出码 0、没有红文件、报告都在 */
const 绿 = (r) => {
  const 码 = Object.values(r.退出码 ?? {});
  return !r.缺记录 && 码.length > 0 && 码.every((x) => x === 0) && !r.红文件.length && !r.没报告.length;
};
const 中位 = (xs) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const 小数 = (x) => (Number.isNaN(x) ? "无" : x.toFixed(3));
/** 有不过的先说不过；没有不过、但数不够的，说没测够 */
const 定 = (坏, 够) => (坏 ? "不过" : 够 ? "过" : "没测够");
const 红因 = (r) =>
  r.缺记录 ? `没有记录（${r.缺记录}）` : `退出码 ${JSON.stringify(r.退出码)}${r.红文件.length ? `，红 ${r.红文件.join(" ")}` : ""}${r.没报告.length ? `，缺报告 ${r.没报告.join(" ")}` : ""}`;

function 算三项(记录) {
  if (new Set(记录.filter((r) => !r.缺记录).map((r) => r.提交)).size > 1) 停("记录来自不同提交，不能一起算");
  const 行 = [];
  const [比, 同型比, 数不同, 两红] = [[], [], [], []];
  const 有效格 = new Set();
  const 组 = Map.groupBy(记录, (r) => JSON.stringify([r.跑次 ?? "", r.轮, r.片]));
  for (const 份 of 组.values()) {
    const { 跑次, 轮, 片 } = 份[0];
    const 名 = `${跑次 ? `${跑次} ` : ""}第${轮}轮片${片}`;
    const [现们, 两们] = ["single", "two"].map((方式) => 份.filter((r) => r.方式 === 方式));
    if (现们.length > 1 || 两们.length > 1) 停(`${名}：同一次里记录重了`);
    const [现, 两] = [现们[0], 两们[0]];
    // 两进程红一律记不过，不看现行红没红
    // （作业跑了却没留记录的，补缺() 会占一条，也算红；整条没有是那次没排它，只算不成对）
    if (两 && !绿(两)) 两红.push(`${名}（${红因(两)}）`);
    else if (两 && 两.两库分开 !== true) 两红.push(`${名}（两库分开 ${两.两库分开}）`);
    if (!现 || !绿(现)) {
      行.push(`${名}：不算数，要整对补跑（现行${现 ? `不绿：${红因(现)}` : "没有记录"}）`);
      continue;
    }
    if (!两 || 两.缺记录) {
      行.push(`${名}：不算数，两进程没有记录`);
      continue;
    }
    有效格.add(`${轮}/${片}`);
    const 率 = 两.墙钟秒 / 现.墙钟秒;
    比.push(率);
    const [现型, 两型] = [现, 两].map((r) => r.处理器型号 ?? "未知");
    const 同型 = 现型 === 两型 && 现型 !== "未知";
    if (同型) 同型比.push(率);
    const 差 = ["文件数", "文件指纹", "通过", "跳过"].filter((k) => 现[k] !== 两[k]);
    if (差.length || !现.清单一致 || !两.清单一致) 数不同.push(`${名}（${差.map((k) => `${k} ${现[k]}→${两[k]}`).join("，") || "跑的文件和清单对不上"}）`);
    行.push(
      `${名}：现行 ${现.墙钟秒} 秒，两进程 ${两.墙钟秒} 秒${绿(两) ? "" : "（红）"}，比 ${率.toFixed(3)}；处理器 ${同型 ? 现型 : `【型号不同】${现型} → ${两型}`}；文件 ${现.文件数}/${两.文件数} 通过 ${现.通过}/${两.通过} 跳过 ${现.跳过}/${两.跳过}；内存峰值 ${现.内存峰值MB}/${两.内存峰值MB} MB，交换 ${两.交换峰值MB} MB，${两.核数} 核；各份秒 ${JSON.stringify(两.各份秒)}，拷目录 ${两.拷目录秒}`,
    );
  }
  // 每轮每片都要有一对有效的，补跑多出来的不能顶别的格
  const 缺格 = 轮们.flatMap((轮) => 片们.filter((片) => !有效格.has(`${轮}/${片}`)).map((片) => `第${轮}轮片${片}`));
  const 够 = !缺格.length;
  const 缺话 = 够 ? "" : `有效 ${有效格.size}/${要几对} 对，还缺 ${缺格.join("、")}`;
  const 细 = (...话) => 话.filter(Boolean).join("；");
  const 中 = 中位(比);
  return {
    行,
    同型中位: 中位(同型比),
    同型对数: 同型比.length,
    果: [
      { 名: "1 时长比中位 ≤ 0.70", 判: 定(够 && 中 > 0.7, 够), 细: 细(`${小数(中)}（${比.length} 对）`, `只算同型号的对 ${小数(中位(同型比))}（${同型比.length} 对）`, 缺话) },
      { 名: "2 文件数、通过数、跳过数一致", 判: 定(数不同.length, 够), 细: 细(数不同.join("；") || `${比.length} 对都一致`, 缺话) },
      { 名: "3 两进程红 = 0", 判: 定(两红.length, 够), 细: 细(两红.join("；") || "0", 缺话) },
    ],
  };
}

/** 整套一次：12 片都真用两进程跑过且绿、整套成功、≤ 25 分。记录 = 按片号放的 EXP2P */
function 算一次整套({ run, jobs, 记录 }) {
  const 重测 = (j) => j.name === "速度闸门 B 重测" && j.conclusion !== "skipped";
  // 重测真跑了时，等它的两个汇总任务也不算；没重测就全算
  const 不算 = jobs.some(重测) ? (j) => 重测(j) || j.name === "E2E" || j.name === "耗时" : () => false;
  const 末 = Math.max(...jobs.filter((j) => j.conclusion !== "skipped" && !不算(j)).map((j) => Date.parse(j.completed_at)));
  const 分 = (末 - Date.parse(run.created_at)) / 60000;
  const 坏片 = [];
  for (let 片 = 1; 片 <= 单测片数; 片++) {
    const r = 记录[片];
    if (!r || r.方式 !== "two" || r.片 !== 片 || !绿(r) || !r.清单一致 || r.两库分开 !== true) 坏片.push(片);
  }
  return {
    过: run.conclusion === "success" && !坏片.length && 分 <= 25,
    细: `run ${run.id}：${分.toFixed(1)} 分，结论 ${run.conclusion}，${坏片.length ? `片 ${坏片.join("、")} 没有合格的两进程记录` : `${单测片数} 片都有两进程记录`}，提交 ${run.head_sha.slice(0, 10)}`,
  };
}

function 算第四项(整套们) {
  const 各 = [...new Map(整套们.map((x) => [String(x.run.id), x])).values()].map(算一次整套);
  const 够 = 各.length >= 要几次整套;
  return {
    名: `4 整套 ≤ 25 分，${要几次整套} 次都过（不算速度闸门重测）`,
    判: 定(各.some((x) => !x.过), 够),
    细: [...各.map((x) => x.细), ...(够 ? [] : [`只有 ${各.length}/${要几次整套} 次`])].join("；"),
  };
}

function 总评(果) {
  const 有 = (判) => 果.filter((x) => x.判 === 判).map((x) => x.名[0]);
  if (有("不过").length) return { 话: `不过（第 ${有("不过").join("、")} 项）`, 码: 1 };
  if (有("没测够").length) return { 话: `没测够（第 ${有("没测够").join("、")} 项）`, 码: 3 };
  return { 话: "四个都过", 码: 0 };
}

// ---------- 从 GitHub 读 ----------

const gh = (p) => execFileSync("gh", ["api", p], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });

function 取jobs(id, 第几次) {
  const jobs = [];
  for (let p = 1; ; p++) {
    const 页 = JSON.parse(gh(`repos/${库}/actions/runs/${id}/attempts/${第几次}/jobs?per_page=100&page=${p}`));
    jobs.push(...页.jobs);
    if (jobs.length >= 页.total_count || !页.jobs.length) return jobs;
  }
}
function 取run(id) {
  const run = JSON.parse(gh(`repos/${库}/actions/runs/${id}`));
  if (run.status !== "completed") 停(`run ${id} 还没跑完（${run.status}）`);
  return run;
}
/** 日志每行前有时刻；脚本原文不会回显成「EXP2P {」开头的行 */
function 取记录(job) {
  let 日志;
  try {
    日志 = gh(`repos/${库}/actions/jobs/${job.id}/logs`);
  } catch (e) {
    // 机器半路没了的作业没有日志；别的错（断网、没权限）照抛
    if (!/HTTP 404/.test(String(e.stderr))) throw e;
    return null;
  }
  const m = 日志.match(/^\S+ EXP2P (\{.*\})\r?$/m);
  return m ? JSON.parse(m[1]) : null;
}

/** 作业没留下记录也要占一条，不然两进程把机器跑垮了会当成没这回事 */
function 补缺(job, runId) {
  const m = job.name.match(/^第 (\d+) 轮 片 (\d+) (single|two)$/);
  if (!m) return null;
  return { 缺记录: `作业 ${job.conclusion}`, 跑次: `${runId}#${job.run_attempt}`, 轮: Number(m[1]), 片: Number(m[2]), 方式: m[3] };
}
/** 只重跑一部分时，没重跑的作业可能在后一次里又列一遍，按内容去重 */
const 去重 = (记录) => [...new Map(记录.map((r) => [JSON.stringify(r), r])).values()];

function 读试验(ids) {
  const 记录 = [];
  for (const id of new Set(ids)) {
    const 共几次 = 取run(id).run_attempt;
    for (let n = 1; n <= 共几次; n++) for (const j of 取jobs(id, n)) 记录.push(取记录(j) ?? 补缺(j, id));
  }
  return 去重(记录.filter(Boolean));
}

function 读整套(id) {
  const run = 取run(id);
  // 重跑会把红的、慢的那次盖掉，不认
  if (run.run_attempt !== 1) 停(`整套 run ${id} 重跑过（第 ${run.run_attempt} 次），不算分，换一个新的 run`);
  const jobs = 取jobs(id, 1);
  const 记录 = {};
  for (const j of jobs) {
    const m = j.name.match(/^单元测试 (\d+)\/12$/);
    if (m) 记录[m[1]] = 取记录(j);
  }
  return { run, jobs, 记录 };
}

// ---------- 自测 ----------

function 自测() {
  const 造 = (轮, 片, 方式) => ({
    提交: "a", 跑次: "1#1", 轮, 片, 方式, 墙钟秒: 方式 === "two" ? 600 : 1000, 拷目录秒: 5, 各份秒: {}, 退出码: 方式 === "two" ? { 甲: 0, 乙: 0, 串行: 0 } : { 现行: 0 },
    文件数: 9, 文件指纹: "f", 清单一致: true, 通过: 90, 跳过: 1, 失败: 0, 红文件: [], 没报告: [], 两库分开: 方式 === "two" ? true : null, 处理器型号: "甲型", 核数: 4, 内存峰值MB: 1, 交换峰值MB: 0,
  });
  /** 9 对全好；改(r) 返回要盖的字段，返回 null 就是没这条 */
  const 一套 = (改 = () => ({}), 跑次 = "1#1") =>
    轮们.flatMap((轮) => 片们.flatMap((片) => ["single", "two"].map((方式) => {
      const r = { ...造(轮, 片, 方式), 跑次 };
      const 盖 = 改(r);
      return 盖 && { ...r, ...盖 };
    }))).filter(Boolean);
  const 头 = (r) => r.轮 === 1 && r.片 === 4;
  const 头改 = (现, 两) => (r) => (头(r) ? (r.方式 === "single" ? 现 : 两) : {});
  const 红 = { 退出码: { 甲: 1, 乙: 0 }, 红文件: ["x"], 失败: 1 };
  const 现红 = { 退出码: { 现行: 1 }, 红文件: ["x"], 失败: 1 };

  const 整 = (id, { 分 = 24, 结论 = "success", 改 = () => ({}), 加 = [] } = {}) => ({
    run: { id, conclusion: 结论, head_sha: "0123456789ab", created_at: new Date(0).toISOString() },
    jobs: [{ name: "单元测试 1/12", conclusion: "success", completed_at: new Date(分 * 60000).toISOString() }, ...加],
    记录: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 改(i + 1) && { ...造(1, i + 1, "two"), ...改(i + 1) }])),
  });
  const 重测加 = (结论) => [["速度闸门 B 重测", 结论], ["E2E", "success"]].map(([name, conclusion]) => ({ name, conclusion, completed_at: new Date(40 * 60000).toISOString() }));

  let 错 = 0;
  let 条 = 0;
  const 核 = (名, 得, 要) => {
    条++;
    if (JSON.stringify(得) === JSON.stringify(要)) return;
    错++;
    console.error(`自测红：${名}：得 ${JSON.stringify(得)}，要 ${JSON.stringify(要)}`);
  };
  const 三 = (记录) => 算三项(记录).果.map((x) => x.判).join(" ");
  const 四 = (...xs) => 算第四项(xs).判;

  核("全好", 三(一套()), "过 过 过");
  // 1 两进程红一律不过；现行不绿不算数
  核("两边红同一个文件", 三(一套(头改(现红, 红))), "没测够 没测够 不过");
  核("现行红、两进程退出码非 0 但没有红文件", 三(一套(头改(现红, { 退出码: { 甲: 0, 乙: 1 } }))), "没测够 没测够 不过");
  核("现行绿、两进程退出码非 0 但没有红文件", 三(一套(头改({}, { 退出码: { 甲: 0, 乙: 1 } }))), "过 过 不过");
  核("两进程被信号停掉", 三(一套(头改({}, { 退出码: { 甲: 0, 乙: "信号 SIGKILL" } }))), "过 过 不过");
  核("两进程缺报告", 三(一套(头改({}, { 没报告: ["乙"] }))), "过 过 不过");
  核("两进程有红文件", 三(一套(头改({}, { 红文件: ["x"] }))), "过 过 不过");
  核("那次没排两进程", 三(一套(头改({}, null))), "没测够 没测够 没测够");
  核("两进程作业没留记录", 三(一套(头改({}, { 缺记录: "作业 failure" }))), "没测够 没测够 不过");
  核("两份库没分开", 三(一套(头改({}, { 两库分开: false }))), "过 过 不过");
  核("只有现行红", 三(一套(头改(现红, {}))), "没测够 没测够 没测够");
  核("现行缺报告", 三(一套(头改({ 没报告: ["现行"] }, {}))), "没测够 没测够 没测够");
  核("现行整条没有", 三(一套(头改(null, {}))), "没测够 没测够 没测够");
  核("只有 8 对", 三(一套((r) => (头(r) ? null : {}))), "没测够 没测够 没测够");
  核("现行红的那对不进时长中位", 算三项(一套(头改({ ...现红, 墙钟秒: 1 }, {}))).果[0].细.startsWith("0.600（8 对）"), true);
  核("整对补跑后够了", 三([...一套(头改(现红, {})), ...一套(undefined, "1#2")]), "过 过 过");
  核("补跑盖不掉两进程红过的", 三([...一套(头改(现红, 红)), ...一套(undefined, "1#2")]), "过 过 不过");
  核("只补现行、不成对", 三([...一套(头改(现红, {})), { ...造(1, 4, "single"), 跑次: "1#2" }]), "没测够 没测够 没测够");
  核("别的格多跑顶不了缺的格", 三([...一套(头改(现红, {})), ...一套((r) => (头(r) ? null : {}), "1#2")]), "没测够 没测够 没测够");
  核("时长不过", 三(一套((r) => (r.方式 === "two" ? { 墙钟秒: 710 } : {}))), "不过 过 过");
  核("时长正好 0.70", 三(一套((r) => (r.方式 === "two" ? { 墙钟秒: 700 } : {}))), "过 过 过");
  核("通过数不同", 三(一套(头改({}, { 通过: 89 }))), "过 不过 过");
  核("补缺认得出是哪一格", 补缺({ name: "第 2 轮 片 7 two", conclusion: "cancelled", run_attempt: 3 }, 5), { 缺记录: "作业 cancelled", 跑次: "5#3", 轮: 2, 片: 7, 方式: "two" });
  核("后一次又列一遍的去重", 去重([...一套(), ...一套()]).length, 18);

  // 2 处理器型号
  const 混 = 算三项(一套((r) => (r.轮 === 1 && r.方式 === "two" ? { 处理器型号: "乙型", 墙钟秒: 100 } : r.轮 === 2 && r.方式 === "two" ? { 墙钟秒: 650 } : {})));
  核("同型号另算中位", [混.同型对数, 混.同型中位], [6, 0.625]);
  核("型号不同的标出来", 混.行.filter((x) => x.includes("【型号不同】甲型 → 乙型")).length, 3);
  核("全部的中位照旧", 混.果[0].细.startsWith("0.600（9 对）；只算同型号的对 0.625（6 对）"), true);
  const 无型 = 算三项(一套(() => ({ 处理器型号: undefined })));
  核("没记型号的不当同型号", [无型.同型对数, 无型.果[0].细.includes("只算同型号的对 无（0 对）")], [0, true]);

  // 3 整套要三次
  核("整套三次都过", 四(整(1), 整(2), 整(3)), "过");
  核("整套没跑", 四(), "没测够");
  核("整套只有两次", 四(整(1), 整(2)), "没测够");
  核("同一个 run 填三遍", 四(整(1), 整(1), 整(1)), "没测够");
  核("有一次超 25 分", 四(整(1), 整(2, { 分: 25.1 }), 整(3)), "不过");
  核("有一次结论不是成功", 四(整(1), 整(2, { 结论: "failure" }), 整(3)), "不过");
  核("有一片没有两进程记录", 四(整(1), 整(2), 整(3, { 改: (片) => (片 === 12 ? null : {}) })), "不过");
  核("有一片还是现行跑法", 四(整(1), 整(2), 整(3, { 改: (片) => (片 === 5 ? { 方式: "single" } : {}) })), "不过");
  核("有一片的记录是别的片", 四(整(1), 整(2), 整(3, { 改: (片) => (片 === 5 ? { 片: 6 } : {}) })), "不过");
  核("有一片两进程红", 四(整(1), 整(2), 整(3, { 改: (片) => (片 === 5 ? 红 : {}) })), "不过");
  核("重测真跑了不算进时长", 四(整(1), 整(2), 整(3, { 加: 重测加("success") })), "过");
  核("没重测就全算", 四(整(1), 整(2), 整(3, { 加: 重测加("skipped") })), "不过");

  核("总评", [["过", "过"], ["过", "没测够"], ["没测够", "不过"]].map((x) => 总评(x.map((判, i) => ({ 名: `${i + 1}`, 判 }))).码), [0, 3, 1]);
  console.log(错 ? `自测红 ${错}/${条} 条` : `自测过：${条} 条`);
  return 错 ? 1 : 0;
}

// ---------- 入口 ----------

function 主(参) {
  if (参[0] === "selftest") return 自测();
  const 取参 = (名) => {
    const i = 参.indexOf(名);
    if (i < 0) return null;
    const [, 值] = 参.splice(i, 2);
    return 值 ?? 停(`${名} 后面要跟值`);
  };
  const 记录文件 = 取参("--records");
  const 整套号 = (取参("--full") ?? "").split(",").filter(Boolean);
  if ([...参, ...整套号].some((x) => !/^\d+$/.test(x)) || !记录文件 === !参.length) 停("用法：exp-two-proc-summary.mjs <试验 run id>… [--full <id>,<id>,<id>] | --records <文件> | selftest");
  const 记录 = 记录文件 ? fs.readFileSync(记录文件, "utf8").trim().split("\n").map((x) => JSON.parse(x)) : 读试验(参);
  const { 行, 果 } = 算三项(记录);
  果.push(算第四项([...new Set(整套号)].map(读整套)));
  console.log(`${行.join("\n")}\n`);
  for (const x of 果) console.log(`${x.判}｜${x.名}｜${x.细}`);
  const { 话, 码 } = 总评(果);
  console.log(`\n结论：${话}`);
  return 码;
}

try {
  process.exitCode = 主(process.argv.slice(2));
} catch (e) {
  if (!e.停) throw e;
  console.error(e.message);
  process.exitCode = 2;
}
