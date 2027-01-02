/**
 * 日期守卫扩范围（12-05 用户硬规矩：代码和测试里不写死日历日期、不写「到某日自动生效 / 过某日失效」；B1-6）。
 * 在 tests/src-no-date-literal-guard.test.ts（只扫 src、只认 new Date("20xx") 一类构造）之外，补四块：
 *   1. src/**、scripts/** 全部文件：近期日历日期字面量（引号开头的 "2026-12-31"、new Date("2026…")、new Date(2026, …)、Date.UTC(2026…)、Date.parse("2026…")）。
 *   2. migrations/ 里相对 main **新增**的迁移文件：非注释行里的近期日期（已有迁移、迁移文件名里的时间戳不算）。
 *   3. tests/** 里相对 main **新增行**中的近期日期（旧行不管，只拦新写的）。
 * 写法覆盖：连字符 "2026-12-31"、斜杠 "2026/12/31"、中文「2026年12月31日」（引号内任意位置，含 "截止 2026-12-31" 这种字符串中间）、
 *   new Date / Date.UTC / Date.parse 构造、年份比较（getFullYear() / getUTCFullYear() 与 ≥2025 的年份用 < > <= >= == != 比较）。
 * 「近期」= 2025–9999 年（2099、2100 这类「远未来」字面量也抓，没有约定放行值；手机号尾段 5678/12/03 不算）。只放过明显作反例的 2000-01-01。
 * 已知不覆盖：毫秒时间戳（如 1798675200000）、Python datetime(2026, …) 写法、变量拼出来的日期、先赋值再比年份（`const y = d.getFullYear(); if (y >= 2026)`）。
 * 已知缺口：同一文件里删一行近期日期再加一行（条数不变）会漏；只看已提交内容（工作区未提交的改动不看）。
 * 测试要「未来 / 过去」：`const 基 = Date.now(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基)` 注入时钟，期望按注入时刻推算；不要写任何年份字面量（2026、2099 都不行）。
 * 白名单：每条 文件 + 行内容片段 + 条数（命中数必须正好等于它，多了少了都红，少了说明该删条目）+ 理由。新增先想能不能改成读 Setting / 注入时钟，不行再登记。
 * 「新增」的基线：环境变量 DATE_GUARD_BASE（CI 由「单测范围」job 算好传下来）优先，其次 refs/remotes/ent/main、origin/main 的 merge-base。
 * 本地两个都没有（浅克隆）就跳过 2、3 并在用例名里写明；CI（process.env.CI 为真）上取不到基线直接失败，不跳过。
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const 年 = "(?:20(?:2[5-9]|[3-9]\\d)|2[1-9]\\d\\d|[3-9]\\d{3})(?!\\d)";
// 斜杠写法前面不能是数字或连字符：手机号尾段 13812345678/12/03、138-1234-5678/12/03 的 5678/12/03 不是日期
const 日期 = `(?<!\\d)${年}(?:-[01]\\d-[0-3]\\d|年[01]?\\d月[0-3]?\\d日)|(?<![\\d-])${年}/[01]?\\d/[0-3]?\\d`;
const 年份比较 = `get(?:UTC)?FullYear\\(\\)\\s*(?:[<>]=?|[!=]==?)\\s*${年}\\b|\\b${年}\\s*(?:[<>]=?|[!=]==?)\\s*[\\w.]*get(?:UTC)?FullYear\\(`;
const 构造 = `new Date\\(\\s*["'\`]${年}|new Date\\(\\s*${年}\\s*,|Date\\.UTC\\(\\s*${年}|Date\\.parse\\(\\s*["'\`]${年}|${年份比较}`;
export const 近期规则 = new RegExp(`["'\`][^"'\`]*(?:${日期})|${构造}`);
const 任意近期日期 = new RegExp(`(?:${日期})|${构造}`);
const 注释行 = /^\s*(\/\/|\*|\/\*|#|--)/;

type 白名单项 = { 文件: string; 含: string; 条数: number; 理由: string };
const 白名单: 白名单项[] = [
  { 文件: "src/lib/biz-core/cn-workday.ts", 含: '"2026-', 条数: 8, 理由: "表外年份回落周一到周五，缺节假日表的年() 当年缺表马上、下一年 10 月起在设置页告警；每年按国务院通知人工追加，每补一年同时新增一条白名单（本条 2026 年表）" },
  { 文件: "src/lib/biz-core/cn-workday.ts", 含: '"2027-', 条数: 8, 理由: "表外年份回落周一到周五，缺节假日表的年() 当年缺表马上、下一年 10 月起在设置页告警；每年按国务院通知人工追加，每补一年同时新增一条白名单（本条 2027 年表）" },
  { 文件: "src/lib/mcp/rpc.ts", 含: '"2025-06-18"', 条数: 1, 理由: "MCP 协议版本串，不是日期逻辑、不构造 Date" },
  { 文件: "scripts/backfill-direct-assign-202611.cjs", 含: "Date.UTC(2026", 条数: 2, 理由: "一次性回填脚本，按 2026-11 月窗口回填历史数据（已跑完，留档）；不是自动生效逻辑" },
  { 文件: "scripts/ent-x147-record-only-backfill.ts", 含: "Date.UTC(2026", 条数: 1, 理由: "一次性回填脚本，留痕起点是历史事实（已跑完，留档）" },
  { 文件: "scripts/make-ent-import-sample-platforms.py", 含: '"2026-', 条数: 3, 理由: "生成导入样例 Excel 的造数脚本，日期只是样例内容，不进产品运行" },
  { 文件: "scripts/make-ent-import-sample.py", 含: '"2026-', 条数: 2, 理由: "生成导入样例 Excel 的造数脚本（同上）" },
  { 文件: "scripts/make-ent-import-sample-platforms.py", 含: '"2026/', 条数: 3, 理由: "同上：样例 Excel 里测斜杠日期写法的单元格内容" },
  { 文件: "scripts/make-ent-import-sample.py", 含: '"2026/', 条数: 1, 理由: "同上：样例 Excel 里测斜杠日期写法的单元格内容" },
  { 文件: "scripts/make-ent-import-sample.py", 含: "2026年12月1日", 条数: 1, 理由: "同上：样例说明文字里列举的日期写法示例" },
  { 文件: "scripts/make-xlsx-fixtures.py", 含: '"2026/10/1"', 条数: 1, 理由: "生成测试用 xlsx 夹具的造数脚本，单元格内容是斜杠日期写法样例，不进产品运行" },
  { 文件: "scripts/ent-alert-selftest.sh", 含: "tel-2026-11-19", 条数: 1, 理由: "告警自测脚本：和它注入的固定时钟（BASE=…Z）配套的遥测文件名，不是自动生效逻辑；脚本里的 BASE 和 run 参数是裸日期串，不在引号里、不在本规则范围" },
];

function 副本git(args: string[]): string {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
  return execFileSync("git", args, { cwd: ROOT, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
function 基线(): string | null {
  const 环境 = process.env.DATE_GUARD_BASE?.trim();
  if (环境) return 环境 === "none" ? null : 环境;
  for (const r of ["refs/remotes/ent/main", "refs/remotes/origin/main"]) {
    try {
      return 副本git(["merge-base", r, "HEAD"]).trim();
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

function 全部文件(dir: string, 后缀: RegExp, 出: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "generated" || n === "node_modules" || n === ".next") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) 全部文件(p, 后缀, 出);
    else if (后缀.test(n)) 出.push(p);
  }
  return 出;
}

export function 扫描(行们: string[], 规则: RegExp): number[] {
  const 出: number[] = [];
  行们.forEach((行, i) => {
    // 行尾 // 注释不算（前面要有空白，免得误伤 https://）；只在 // 之前三种引号各自成对时才截，免得 "a // b" 这种字符串里的 // 把后半截吞掉
    let 判 = 行;
    const m = /\s\/\/.*$/.exec(行);
    if (m) {
      const 前 = 行.slice(0, m.index);
      const 成对 = (q: string) => (前.split(q).length - 1) % 2 === 0;
      if (成对("'") && 成对('"') && 成对("`")) 判 = 前;
    }
    if (!注释行.test(行) && 规则.test(判)) 出.push(i + 1);
  });
  return 出;
}

/** 把命中按白名单扣掉，返回没登记的命中和对不上条数的白名单项 */
function 对白名单(命中: Map<string, string[]>): { 未登记: string[]; 条数不符: string[] } {
  const 未登记: string[] = [];
  const 条数不符: string[] = [];
  const 用过 = new Map<白名单项, number>();
  for (const [文件, 行们] of 命中) {
    for (const 行 of 行们) {
      const 项 = 白名单.find((w) => w.文件 === 文件 && 行.includes(w.含));
      if (项) 用过.set(项, (用过.get(项) ?? 0) + 1);
      else 未登记.push(`${文件}: ${行.trim().slice(0, 120)}`);
    }
  }
  for (const w of 白名单) if ((用过.get(w) ?? 0) !== w.条数) 条数不符.push(`${w.文件} 「${w.含}」登记 ${w.条数} 条，实际 ${用过.get(w) ?? 0} 条`);
  return { 未登记, 条数不符 };
}

describe("守卫能认出违规写法、放过允许写法", () => {
  it("近期日期命中", () => {
    for (const 例 of [
      'const a = "2026-12-31";',
      "new Date('2027-01-01T00:00:00Z')",
      "new Date(2026, 0, 1)",
      "Date.UTC(2030, 0, 1)",
      'Date.parse("2026-01-01")',
      'const a = "2026/12/31";', // 斜杠
      'const a = "2026年12月31日";', // 中文
      'const a = "截止 2026-12-31 前";', // 字符串中间
      "if (d.getFullYear() >= 2026) x();", // 年份比较
      "if (new Date().getUTCFullYear() === 2030) x();",
      "if (2026 <= now.getFullYear()) x();",
      'const a = "2098-01-01";', // 近期范围到 2099
      'new Date("2099-01-01T00:00:00Z")', // 2099 也抓，不当约定的远期放行
      'const a = "2099/01/01";',
      "if (d.getFullYear() === 2099) x();",
      "Date.UTC(2099, 0, 1)",
      'const a = "2100-01-01";', // 2100 以后
      'const a = "9999-12-31";',
      "Date.UTC(2100,0,1)",
      'new Date("2100-01-01T00:00:00Z")',
      'const a = "2100/01/01";',
      'const a = "2100年1月1日";',
      "if (d.getFullYear() >= 2100) x();",
    ]) {
      expect(近期规则.test(例), 例).toBe(true);
    }
  });
  it("反例 2000 / 动态日期 / 协议串之外的写法不命中", () => {
    for (const 例 of ['new Date("2000-01-01")', "new Date(v)", "Date.UTC(y, m, 1)", "const n = 20260;", 'x = "13812345678/12/03"', 'x = "138-1234-5678/12/03"', "Date.UTC(21000, 0, 1)", 'const a = "1999-12-31";', "if (d.getFullYear() > y) x();"]) {
      expect(近期规则.test(例), 例).toBe(false);
    }
  });
  it("注释行不算", () => {
    expect(扫描(['const s = "a // b"; if (Date.now() > Date.parse("2027-01-01")) x();'], 近期规则)).toEqual([1]);
    expect(扫描(['// "2026-12-31"', ' * new Date("2026-01-01")', "# 2026-01-01", 'x = "2026-01-01"'], 近期规则)).toEqual([4]);
  });
});

describe("src/** 和 scripts/** 不写死近期日期（白名单除外）", () => {
  it("全部命中都登记在白名单，且条数对得上", () => {
    const 命中 = new Map<string, string[]>();
    const 文件们 = [
      ...全部文件(join(ROOT, "src"), /\.(ts|tsx)$/),
      ...全部文件(join(ROOT, "scripts"), /\.(ts|tsx|js|mjs|cjs|py|sh)$/),
    ];
    for (const f of 文件们) {
      const 行们 = readFileSync(f, "utf8").split("\n");
      const 号们 = 扫描(行们, 近期规则);
      if (号们.length) 命中.set(relative(ROOT, f), 号们.map((n) => 行们[n - 1]));
    }
    const { 未登记, 条数不符 } = 对白名单(命中);
    expect(未登记, "新写了近期日期字面量：改成读 Setting / 注入时钟按当前时刻推算，实在不行再登记白名单").toEqual([]);
    expect(条数不符).toEqual([]);
  });
});

const 基 = 基线();
const 有基 = 基 !== null;

describe("CI 上必须有基线", () => {
  it("process.env.CI 为真时取不到基线就失败（不许悄悄跳过新增检查）", () => {
    if (process.env.CI) expect(基, "CI 上没拿到基线：看 ci.yml 的 date_base 输出和 unit job 的 DATE_GUARD_BASE").not.toBeNull();
  });
});

describe(`新增迁移文件不写近期日期${有基 ? "" : "（无 main 基线，跳过）"}`, () => {
  it.skipIf(!有基)("相对 main 新增的 migrations/*.sql 非注释行没有近期日期", () => {
    const 新增 = 副本git(["diff", "--name-only", "-z", "--diff-filter=A", `${基}`, "HEAD", "--", "migrations"])
      .split("\0")
      .filter((f) => /\.(sql|js|mjs|ts)$/.test(f));
    const 坏: string[] = [];
    for (const f of 新增) {
      const 行们 = readFileSync(join(ROOT, f), "utf8").split("\n");
      for (const n of 扫描(行们, 任意近期日期)) 坏.push(`${f}:${n}`);
    }
    expect(坏, "迁移里写死日期：起点要存 Setting，迁移补原值时不要把日历日期当逻辑").toEqual([]);
  });
});

describe(`tests/** 新增行不写近期日期${有基 ? "" : "（无 main 基线，跳过）"}`, () => {
  it.skipIf(!有基)("相对 main 新增 / 改写的行里没有近期日期（2000 反例除外）", () => {
    const diff = 副本git(["-c", "core.quotePath=false", "diff", "-U0", "--no-color", `${基}`, "HEAD", "--", "tests"]);
    const 坏: string[] = [];
    let 文件 = "";
    for (const 行 of diff.split("\n")) {
      if (行.startsWith("+++ b/")) 文件 = 行.slice(6);
      else if (行.startsWith("+") && !行.startsWith("+++") && !注释行.test(行.slice(1)) && 任意近期日期.test(行)) {
        if (文件 === "tests/date-guard-scope.test.ts" || 文件 === "tests/tests-no-date-literal-guard.test.ts") continue; // 两个守卫自己的反例
        坏.push(`${文件}: ${行.slice(1).trim().slice(0, 100)}`);
      }
    }
    expect(坏, "测试里新写了近期日期：用注入时钟（vi.setSystemTime(基)）、期望按注入时刻推算").toEqual([]);
  });
});
