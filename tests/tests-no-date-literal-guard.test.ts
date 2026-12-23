/**
 * 守卫（12-07 用户：代码和测试不写死日历日期、不用 2099；测试用注入时钟，期望值按输入日期推算）：
 * 扫 tests/ 与 e2e 系列目录，抓写死的日历年：Date.UTC(20xx…)、new Date("20xx-…") / new Date(20xx, …)、Date.parse("20xx…")、
 * vi.setSystemTime(…20xx…)，以及 2099 这类远期年。和 src-no-date-literal-guard 同一套思路，但存量很多，所以按基线冻结：
 *   - 基线是「命中行数」的上限（数量，不是日期）。新增写死日期会超过基线、变红。
 *   - 清理存量后必须把 基线 调小：命中数低于基线也报红（提示「把基线调小到 N」），防止降下来的额度被悄悄占用；不许往大改；真要放行写在 白名单 里并注明理由。
 *   - 文件里真注入了时钟（setSystemTime；useFakeTimers 不带 toFake 或 toFake 含 Date；注释不算；e2e 目录不放行，时钟已注入，写死年份不会变时间炸弹）：年份字面量不算违规；2099 仍一律算（只在日期构造里认，避免金额 2099 误报）。
 * 做法：改成 new Date(Date.now() + N * 86400000) / 注入时钟 / 按输入日期推算期望值。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

/** 存量命中行数（12-07 按「注入时钟的文件放行」新规则重数：936 → 765；12-07 收紧 2099 与注入判定后复数仍 765；跟 main 505ebae4 后 764；int/1208-b 去掉年份拼串、跟班车 A 并 main #684 后 734，不含注释行与白名单）。只许调小，低于它也红。 */
const 基线 = 727;
/** 白名单：整文件放行（写理由）。守卫自身含反例字面量；date-guard-scope 同理。 */
const 白名单 = new Set<string>(["tests/tests-no-date-literal-guard.test.ts", "tests/date-guard-scope.test.ts"]);
const 目录 = ["tests", "e2e", "e2e-ent", "e2e-layout"];
const 命中 =
  /Date\.UTC\(\s*\d{4}|new Date\(\s*["'`]\d{4}|new Date\(\s*\d{4}\s*,|Date\.parse\(\s*["'`]\d{4}|setSystemTime\(\s*(new Date\(\s*)?["'`]?\d{4}/;
/** 远期 2099：日期构造括号里出现 2099，或 2099-月 / 2099/月 / 2099年 这类日期写法（字符串、对象字段、变量都算）；金额 2099 不误报；注入时钟的文件里也算违规。 */
const 远期 = /(?:new Date|Date\.UTC|Date\.parse|setSystemTime)\([^)]*\b2099\b|\b2099(?:-[01]?\d|\/[01]?\d|年)/;
/**
 * 按真实当前时间推月份（红线 3：测试用固定注入时钟，跨月边界会飘）：北京日期(…).slice(0, 7)、businessDayjs().format("YYYY-MM") 等。
 * 窄模式，不进基线、一律红；businessDayjs(某输入) 带参数的不算（期望值按输入推算）。
 */
const 真实月 = /北京日期\([^)]*\)\s*\.slice\(\s*0\s*,\s*7\s*\)|businessDayjs\(\s*\)(?:\.\w+\([^)]*\))*\.format\(\s*["'`]YYYY-MM["'`]\s*\)/;
/** 去掉注释行（注释里写 vi.setSystemTime( 不算注入） */
const 注释行 = /^\s*(\/\/|\*|\/\*)/;
/**
 * 文件里真的注入了时钟：有 setSystemTime(；或 useFakeTimers( 不带 toFake；或 toFake 里含 "Date"。
 * e2e 系列目录一律不算（page.clock 只假浏览器时钟）。
 */
export function 有注入(全文: string, e2e: boolean): boolean {
  if (e2e) return false;
  const 码 = 全文.split("\n").filter((l) => !注释行.test(l)).join("\n");
  if (/\bsetSystemTime\s*\(/.test(码)) return true;
  for (const m of 码.matchAll(/\buseFakeTimers\s*\(/g)) {
    const 参 = 码.slice(m.index! + m[0].length, m.index! + m[0].length + 300).split(/\)\s*;?/)[0];
    if (!/toFake/.test(参) || /toFake[^\]]*Date/.test(参)) return true;
  }
  return false;
}
export function 真实当前月(行: string): boolean {
  return 真实月.test(行);
}
export function 违规行(行: string, 已注入: boolean): boolean {
  return 远期.test(行) || (!已注入 && 命中.test(行));
}

function 全部文件(dir: string, 出: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "generated") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) 全部文件(p, 出);
    else if (/\.(ts|tsx|mjs)$/.test(n)) 出.push(p);
  }
  return 出;
}

function 扫真实月(): string[] {
  const 出: string[] = [];
  for (const d of 目录) {
    const 根 = join(process.cwd(), d);
    if (!existsSync(根)) continue;
    for (const f of 全部文件(根)) {
      const rel = relative(process.cwd(), f);
      if (白名单.has(rel)) continue;
      readFileSync(f, "utf8").split("\n").forEach((行, i) => {
        if (真实当前月(行) && !注释行.test(行)) 出.push(`${rel}:${i + 1}`);
      });
    }
  }
  return 出;
}

function 扫(): string[] {
  const 出: string[] = [];
  for (const d of 目录) {
    const 根 = join(process.cwd(), d);
    if (!existsSync(根)) continue;
    for (const f of 全部文件(根)) {
      const rel = relative(process.cwd(), f);
      if (白名单.has(rel)) continue;
      const 全文 = readFileSync(f, "utf8");
      const 已注入 = 有注入(全文, d.startsWith("e2e"));
      全文.split("\n").forEach((行, i) => {
        if (违规行(行, 已注入) && !注释行.test(行)) 出.push(`${rel}:${i + 1}`);
      });
    }
  }
  return 出;
}

describe("tests/ 不按真实当前时间推月份（零基线）", () => {
  it("没有命中", () => {
    expect(扫真实月(), "按真实当前时间推月份会跨月飘：改成注入时钟（vi.useFakeTimers({ toFake: ['Date'] }) + setSystemTime）").toEqual([]);
  });
  it("守卫认得出：命中样例红、合规写法绿", () => {
    for (const 例 of ['北京日期(0).slice(0, 7) + "-01"', "const m = 北京日期(-1).slice(0,7);", 'businessDayjs().format("YYYY-MM")', "businessDayjs().startOf('month').format('YYYY-MM')"]) expect(真实当前月(例), 例).toBe(true);
    for (const 例 of ['businessDayjs(月初).add(1, "month").format("YYYY-MM-DD")', 'businessDayjs(输入).format("YYYY-MM")', "北京日期(0).slice(0, 10)", "x.slice(0, 7)"]) expect(真实当前月(例), 例).toBe(false);
  });
});

describe("tests/ 与 e2e*/ 不新增写死日历日期", () => {
  it("命中行数与基线一致（不超过；低于则要调小基线）", () => {
    const 命 = 扫();
    expect(命.length, `写死日期的行数 ${命.length} 低于基线 ${基线}：把基线调小到 ${命.length}（别让降下来的额度被悄悄占用）。`).toBeGreaterThanOrEqual(基线);
    expect(
      命.length,
      `写死日期的行数 ${命.length} 超过基线 ${基线}：新增的请改成注入时钟 / 相对 Date.now() / 按输入日期推算期望值。命中末 10 条：\n${命.slice(-10).join("\n")}`,
    ).toBeLessThanOrEqual(基线);
  });
  it("注入时钟的判定：只认真正假 Date 的写法，注释不算，e2e 不放行", () => {
    expect(有注入("vi.setSystemTime(now)", false)).toBe(true);
    expect(有注入("vi.useFakeTimers()", false)).toBe(true);
    expect(有注入("vi.useFakeTimers({ toFake: ['Date'] })", false)).toBe(true);
    expect(有注入("vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })", false)).toBe(false);
    expect(有注入("// vi.setSystemTime(now)\n * vi.useFakeTimers()", false)).toBe(false);
    expect(有注入("vi.setSystemTime(now)", true)).toBe(false);
  });
  it("守卫自己认得出违规写法", () => {
    for (const 例 of [
      "Date.UTC(2030, 0, 1)",
      'new Date("2030-01-01")',
      "new Date('2030-01-01T00:00:00Z')",
      "new Date(2030, 0, 1)",
      'vi.setSystemTime(new Date("2030-01-01"))',
      "vi.setSystemTime(2030)",
    ]) expect(违规行(例, false), 例).toBe(true);
    for (const 例 of ["new Date('2099-01-01')", "Date.UTC(2099, 0, 1)", "vi.setSystemTime(new Date(2099, 0, 1))"]) expect(违规行(例, true), 例).toBe(true);
    for (const 例 of ["Date.UTC(2030, 0, 1)", 'new Date("2030-01-01")', 'vi.setSystemTime(new Date("2030-01-01"))']) expect(违规行(例, true), 例).toBe(false);
    for (const 例 of ['const FAR = "2099-12-31";', "expiresAt: '2099-01-01T00:00:00Z'", "const d = '2099/01/01';", "到 2099年 到期"]) {
      expect(违规行(例, false), 例).toBe(true);
      expect(违规行(例, true), 例).toBe(true);
    }
    for (const 例 of ["const 价 = 2099;", "金额 2099 元", "new Date(v)", "Date.UTC(y, m, d)", "vi.setSystemTime(now)", "new Date(Date.now() + 1)"]) {
      expect(违规行(例, false), 例).toBe(false);
      expect(违规行(例, true), 例).toBe(false);
    }
  });
});
