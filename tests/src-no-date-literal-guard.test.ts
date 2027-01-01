/**
 * 守卫（12-05 用户：代码里不写死日历日期、不写「到某日自动生效 / 失效」）：src 下不许出现 `new Date("20xx-…")` / `new Date(20xx, …)` / `Date.UTC(20xx…)` 这类日期字面量。
 * 起点 / 起日要存 Setting（部署迁移补原值，见 migrations/20261205*.sql、src/lib/project-core/pending-claim-start.ts），读不到时写清取舍。
 * 白名单（只许这些文件）：
 *   - src/lib/enterprise/cn-workday.ts：国务院放假安排表是数据，写在 `["2026-01-01", …]` 字符串数组里，不构造 Date 字面量（现在不命中；真要在这里写 new Date("20xx-") 才用得上白名单）
 *   - src/lib/mcp/rpc.ts：协议版本串 "2025-06-18" 等，不是日期逻辑，也不构造 Date
 * 要加白名单：写在下面的 白名单 里并注明理由。
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const 白名单 = new Set<string>(["src/lib/enterprise/cn-workday.ts", "src/lib/mcp/rpc.ts"]);
const 命中 = /new Date\(\s*["'`]20\d{2}|new Date\(\s*20\d{2}\s*,|Date\.UTC\(\s*20\d{2}|Date\.parse\(\s*["'`]20\d{2}|["'`]20\d{2}-\d{2}-\d{2}T\d{2}/;

function 全部文件(dir: string, 出: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === "generated" || n === "node_modules") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) 全部文件(p, 出);
    else if (/\.(ts|tsx)$/.test(n)) 出.push(p);
  }
  return 出;
}

describe("src 不写死日历日期", () => {
  it("没有 new Date(\"20xx-…\") / Date.UTC(20xx…) 字面量（白名单除外）", () => {
    const 坏: string[] = [];
    for (const f of 全部文件(join(process.cwd(), "src"))) {
      const rel = relative(process.cwd(), f);
      if (白名单.has(rel)) continue;
      readFileSync(f, "utf8").split("\n").forEach((行, i) => {
        if (命中.test(行) && !/^\s*(\/\/|\*|\/\*)/.test(行)) 坏.push(`${rel}:${i + 1}`);
      });
    }
    expect(坏).toEqual([]);
  });
  it("守卫自己认得出违规写法", () => {
    for (const 例 of ['new Date("2030-01-01")', "new Date('2030-01-01T00:00:00Z')", "new Date(2030, 0, 1)", "Date.UTC(2030, 0, 1)"]) expect(命中.test(例)).toBe(true);
    expect(命中.test("new Date(v)")).toBe(false);
  });
});
