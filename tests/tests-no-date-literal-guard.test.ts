/**
 * 守卫（12-07 用户：代码和测试不写死日历日期、不用 2099；测试用注入时钟，期望值按输入日期推算）：
 * 扫 tests/ 与 e2e 系列目录，抓写死的日历年：Date.UTC(20xx…)、new Date("20xx-…") / new Date(20xx, …)、Date.parse("20xx…")、
 * vi.setSystemTime(…20xx…)，以及 2099 这类远期年。和 src-no-date-literal-guard 同一套思路，但存量很多，所以按基线冻结：
 *   - 基线是「命中行数」的上限（数量，不是日期）。新增写死日期会超过基线、变红。
 *   - 清理存量后必须把 基线 调小：命中数低于基线也报红（提示「把基线调小到 N」），防止降下来的额度被悄悄占用；不许往大改；真要放行写在 白名单 里并注明理由。
 *   - 文件里调用了 vi.setSystemTime / vi.useFakeTimers（时钟已注入，写死年份不会变时间炸弹）：年份字面量不算违规；2099 仍一律算（只在日期构造里认，避免金额 2099 误报）。
 * 做法：改成 new Date(Date.now() + N * 86400000) / 注入时钟 / 按输入日期推算期望值。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

/** 存量命中行数（12-07 按「注入时钟的文件放行」新规则重数：936 → 765，不含注释行与白名单）。只许调小，低于它也红。 */
const 基线 = 765;
/** 白名单：整文件放行（写理由）。守卫自身含反例字面量；date-guard-scope 同理。 */
const 白名单 = new Set<string>(["tests/tests-no-date-literal-guard.test.ts", "tests/date-guard-scope.test.ts"]);
const 目录 = ["tests", "e2e", "e2e-ent", "e2e-layout"];
const 命中 =
  /Date\.UTC\(\s*\d{4}|new Date\(\s*["'`]\d{4}|new Date\(\s*\d{4}\s*,|Date\.parse\(\s*["'`]\d{4}|setSystemTime\(\s*(new Date\(\s*)?["'`]?\d{4}/;
/** 远期 2099：只在日期构造里认（金额 2099 不误报）；注入时钟的文件里也算违规。 */
const 远期 = /(?:new Date|Date\.UTC|Date\.parse|setSystemTime)\([^)]*\b2099\b/;
/** 文件里调用了注入时钟 */
const 有注入时钟 = /\b(?:setSystemTime|useFakeTimers)\s*\(/;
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

function 扫(): string[] {
  const 出: string[] = [];
  for (const d of 目录) {
    const 根 = join(process.cwd(), d);
    if (!existsSync(根)) continue;
    for (const f of 全部文件(根)) {
      const rel = relative(process.cwd(), f);
      if (白名单.has(rel)) continue;
      const 全文 = readFileSync(f, "utf8");
      const 已注入 = 有注入时钟.test(全文);
      全文.split("\n").forEach((行, i) => {
        if (违规行(行, 已注入) && !/^\s*(\/\/|\*|\/\*)/.test(行)) 出.push(`${rel}:${i + 1}`);
      });
    }
  }
  return 出;
}

describe("tests/ 与 e2e*/ 不新增写死日历日期", () => {
  it("命中行数与基线一致（不超过；低于则要调小基线）", () => {
    const 命 = 扫();
    expect(命.length, `写死日期的行数 ${命.length} 低于基线 ${基线}：把基线调小到 ${命.length}（别让降下来的额度被悄悄占用）。`).toBeGreaterThanOrEqual(基线);
    expect(
      命.length,
      `写死日期的行数 ${命.length} 超过基线 ${基线}：新增的请改成注入时钟 / 相对 Date.now() / 按输入日期推算期望值。命中末 10 条：\n${命.slice(-10).join("\n")}`,
    ).toBeLessThanOrEqual(基线);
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
    for (const 例 of ["const 价 = 2099;", "金额 2099 元", "new Date(v)", "Date.UTC(y, m, d)", "vi.setSystemTime(now)", "new Date(Date.now() + 1)"]) {
      expect(违规行(例, false), 例).toBe(false);
      expect(违规行(例, true), 例).toBe(false);
    }
  });
});
