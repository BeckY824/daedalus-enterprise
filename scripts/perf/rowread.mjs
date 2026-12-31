/**
 * 读行数预算和量级对比（T-0580）。读行数不随机器快慢变，拿它当预算。命令行入口是 enterprise-p95.mjs --rows。
 *
 * 库是 SQLite，没有 pg_stat_database 那样的总计数。做法：rowread-hook.cjs 记下页面请求期间的 SQL，
 * 再用 sqlite3 命令行的 `.scanstats on` 在同一份库上重放，把每层扫描 / 查找走过的行数（rows=）加起来。
 * 要求 sqlite3 带 SQLITE_ENABLE_STMT_SCANSTATUS（macOS 自带的有）；没带就报「没量到」。
 * 局限：只重放读语句（改、删的 where 不算）；不带条件的裸 count(*) SQLite 不给扫描行数。
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";

export const 预算余量 = 1.3;
export const 倍数线 = 12;

/** Prisma 查询日志的 params：长得像 JSON 数组，但字符串里的引号不转义、时间是「日期 时间 UTC」 */
export function 解析参数(文本) {
  let 值;
  try {
    值 = JSON.parse(文本);
  } catch {
    值 = [];
    const s = String(文本).trim().slice(1, -1);
    for (let i = 0; i < s.length;) {
      let j;
      if (s[i] === '"') {
        for (j = i + 1; j < s.length && !(s[j] === '"' && (j + 1 === s.length || s[j + 1] === ",")); j++);
        值.push(s.slice(i + 1, j));
        j++;
      } else {
        j = s.indexOf(",", i);
        if (j < 0) j = s.length;
        值.push(JSON.parse(s.slice(i, j)));
      }
      i = j + 1;
    }
  }
  // Prisma 在 SQLite 里把时间存成毫秒整数
  return 值.map((v) => (typeof v === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)? UTC$/.test(v) ? Date.parse(v.replace(" UTC", "Z").replace(" ", "T")) : v));
}

const 字面 = (v) => {
  if (v === null) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "string") return `'${v.replaceAll("'", "''")}'`;
  throw new Error("认不出的参数类型");
};

/** 把 ? / ?N 换成字面值（引号、注释里的问号不动）。个数对不上就抛错 */
export function 代入(sql, 参数) {
  let n = 0;
  let 用到 = 0;
  const 出 = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?\*\/|\?(\d*)/g, (m, 号) => {
    if (号 === undefined) return m;
    const i = 号 ? Number(号) - 1 : n;
    n = i + 1;
    用到 = Math.max(用到, n);
    if (i >= 参数.length) throw new Error("参数比占位少");
    return 字面(参数[i]);
  });
  if (用到 !== 参数.length) throw new Error("参数比占位多");
  return 出;
}

export const 是读语句 = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT\s+INTO|UPDATE\s+[`"\w.]+\s+SET|DELETE\s+FROM)\b/i.test(sql);

/** `.scanstats on` 的输出 → 走过的行数。临时排序树那几行不是读库，不算 */
export function 数行(输出) {
  let 和 = 0;
  for (const m of 输出.matchAll(/^[ |`-]*(?:SCAN|SEARCH) .*\(loops=\d+ rows=(\d+)\)\s*$/gm)) 和 += Number(m[1]);
  return 和;
}

const 跑sqlite = (库, 输入) => execFileSync("sqlite3", [库], { input: 输入, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
/** 有句子出错时 sqlite3 退出码不是 0，输出照样要 */
const 逐句跑 = (库, 输入) => {
  const r = spawnSync("sqlite3", [库], { input: 输入, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  if (r.error) throw r.error;
  return { 出: r.stdout, 错: r.stderr };
};

/** 重放一组 {q, p}，回读行数；量不到回 null（不当成 0） */
export function 重放读行数(库, 句子) {
  try {
    const 自检 = 跑sqlite(":memory:", ".scanstats on\ncreate table t(a);\ninsert into t values(1),(2);\nselect a from t where a > 9;\n");
    if (!数行(自检)) return { rows: null, why: "这台机器的 sqlite3 不带扫描统计" };
    const 读 = 句子.filter((x) => 是读语句(x.q));
    if (!读.length) return { rows: null, why: "一条查询都没记到" };
    const 脚本 = 读.map((x) => `${代入(x.q, 解析参数(x.p))}\n;`).join("\n");
    // 不停在第一条错：库里没建那个索引的句子，应用自己会换一句再查（那句也记到了），跳过；别的读不了的只数个数，写进 缺
    const { 出, 错 } = 逐句跑(库, `.bail off\nPRAGMA query_only = ON;\n.scanstats on\n${脚本}\n`);
    const 缺 = 错.split("\n").filter((l) => /^(Parse error|Runtime error|Error)/.test(l) && !/no such index/.test(l)).length;
    if (缺 >= 读.length) return { rows: null, why: "有查询重放不了" };
    return 缺 ? { rows: 数行(出), 缺 } : { rows: 数行(出) };
  } catch (e) {
    // 报错原话可能带值，只留类别
    return { rows: null, why: e?.code === "ENOENT" ? "没有 sqlite3 命令" : "有查询重放不了" };
  }
}

/**
 * 每页开 3 次取最小。开(页) 回 {ok, status}；返回 页名 → {rows} | {rows: null, why} | {rows: null, open: 状态}。
 * 先把 SQL 收齐，停掉服务后再重放（重放() 由调用方在停服务后调）
 */
export async function 收查询(页面, 开, 日志, 次数 = 3) {
  const 收 = {};
  for (const 页 of 页面) {
    收[页.名] = { 次: [] };
    for (let i = 0; i < 次数; i++) {
      fs.writeFileSync(日志, "");
      const r = await 开(页);
      if (!r.ok) { 收[页.名] = { open: r.status, 次: [] }; break; }
      await new Promise((ok) => setTimeout(ok, 500)); // 引擎的日志回调比响应晚一点
      收[页.名].次.push(fs.readFileSync(日志, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    }
  }
  return 收;
}

export function 取最小(库, 收, 重放 = 重放读行数) {
  return Object.fromEntries(Object.entries(收).map(([名, v]) => {
    if (v.open !== undefined) return [名, { rows: null, open: v.open }];
    const 各 = v.次.map((句) => 重放(库, 句));
    const 量到 = 各.filter((x) => x.rows !== null);
    return [名, 量到.length === 各.length && 量到.length ? { rows: Math.min(...量到.map((x) => x.rows)), ...(Math.max(...量到.map((x) => x.缺 ?? 0)) ? { 缺: Math.max(...量到.map((x) => x.缺 ?? 0)) } : {}) } : { rows: null, why: 各.find((x) => x.rows === null)?.why ?? "没量" }];
  }));
}

/** 现值 → 预算（量不到、打不开的页不进预算） */
export const 出预算 = (页, scale) => ({ scale, pages: Object.fromEntries(Object.entries(页).filter(([, v]) => v.rows !== null).map(([k, v]) => [k, Math.ceil(v.rows * 预算余量)])) });

/** 回不过的条目（字符串）；空 = 过 */
export function 比预算(页, 预算, scale) {
  const 问题 = [];
  for (const [名, v] of Object.entries(页)) {
    const 限 = 预算?.pages?.[名];
    if (v.open !== undefined) 问题.push(`${名}：打不开（${v.open}），没记行数`);
    else if (v.rows === null) 问题.push(`${名}：没量到（${v.why}）`);
    else if (限 === undefined) 问题.push(`${名}：预算里没有，请补（现值 ${v.rows}）`);
    else if (预算.scale !== scale) 问题.push(`${名}：预算是 ${预算.scale} 倍数据的，这次 ${scale} 倍，没法比`);
    else if (v.rows > 限) 问题.push(`${名}：读行数超了，现值 ${v.rows}，上限 ${限}`);
  }
  return 问题;
}

/** 大库 / 小库读行数超过 倍数线 的页（多半在整表扫）；任一边没量到的单列 */
export function 比倍数(小, 大) {
  const 超 = [];
  const 没比 = [];
  for (const [名, v] of Object.entries(大)) {
    const a = 小[名]?.rows ?? null;
    if (a === null || v.rows === null) { 没比.push(名); continue; }
    const 倍 = +(v.rows / Math.max(a, 1)).toFixed(1);
    if (倍 > 倍数线) 超.push({ 页: 名, 小: a, 大: v.rows, 倍 });
  }
  return { 超, 没比 };
}
