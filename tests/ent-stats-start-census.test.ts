/**
 * 起算日全站数字清单守卫（228 第 3、4 条，E-1372）：设了「数据核算起始时间」以后全站统计都按它算。
 * 「统计入口」= 下面 统计入口文件们 这些位置里、读库数数（count / groupBy / aggregate / 原生 count）的文件。
 * 每个这样的文件必须二选一：① 用了 stats-start 的同一个取条件函数（统计起算条件 / 投入起算条件读）；② 写在 不截 里并写清理由。
 * 新加的统计入口没接起算、也没写理由 = 本用例红。纯读源码，不连库、不依赖日期。
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const 根 = join(__dirname, "..");
const 走 = (目录: string): string[] =>
  readdirSync(目录).flatMap((n) => {
    const p = join(目录, n);
    return statSync(p).isDirectory() ? 走(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });

/** 统计入口所在的位置（正则，对相对仓库根的路径）：数据页 / 复盘 / 渠道 / 首页卡 / 问数 / 看板取数 */
const 统计入口文件们: RegExp[] = [
  /^src\/app\/\(app\)\/overview\/[^/]+\.tsx?$/,
  /^src\/lib\/project\/(review-[a-z-]+|eff-talk|home-cards)-db\.ts$/,
  /^src\/lib\/project\/(eff-talk-db|board-todos-db|blocker)\.ts$/,
  /^src\/lib\/enterprise\/channel-[a-z-]+-db\.ts$/,
  /^src\/lib\/report-run\.ts$/,
  /^src\/lib\/enterprise\/coach-topic-db\.ts$/,
  /^src\/lib\/agent\/tools\.ts$/,
  /^src\/lib\/enterprise\/(coach-scope-stats|reply-overdue-stats|repeat-inquiry-v1-board)\.ts$/,
];
const 数数 = /\.(count|groupBy|aggregate)\(|COUNT\(\*\)|count\(\*\)/;
const 接了 = /统计起算条件\(|统计起算客户条件\(|投入起算条件读\(/;

/** 不截的清单：相对路径 → 理由（提醒 / 待办 / 回收 / 权限这类动作不是统计；有数字显示的写清楚为什么） */
const 不截: Record<string, string> = {
  "src/lib/project/board-todos-db.ts": "待办：今日待办卡 / 复盘待办列表是要办的动作（提醒类），数 = 列出来的条数，不截；首页「今日待办」同一口径",
  "src/lib/enterprise/reply-overdue-stats.ts": "超时未回复提醒的内部计数（提醒动作，数的是提醒表行数，不是业务统计）",
  "src/lib/enterprise/repeat-inquiry-v1-board.ts": "重复咨询待选 / 待审批：待办提醒，数 = 要办的件数，不截",
  "src/lib/enterprise/coach-scope-stats.ts": "只给统计包一层「按未收窄范围算」的权限壳，自己不数数",
};

const 全部入口 = 走(join(根, "src"))
  .map((f) => relative(根, f).split("\\").join("/"))
  .filter((p) => 统计入口文件们.some((r) => r.test(p)));

describe("起算日全站统计入口守卫", () => {
  it("守卫自己没失效：统计入口至少扫到一批", () => {
    expect(全部入口.length).toBeGreaterThan(8);
  });

  it.each(全部入口.filter((p) => 数数.test(readFileSync(join(根, p), "utf8"))))("%s：接了统一取条件函数，或写了不截的理由", (p) => {
    const 源 = readFileSync(join(根, p), "utf8");
    const 通过 = 接了.test(源) || (p in 不截 && 不截[p].length >= 8);
    expect(通过, `${p} 读库数数、却没用 统计起算条件() / 投入起算条件读()，也没写进「不截」清单：新加的统计入口要接起算日`).toBe(true);
  });

  it("不截清单里没有过期的条目（文件没了 / 其实接了）", () => {
    for (const p of Object.keys(不截)) {
      expect(全部入口, `${p} 不在统计入口里了，从清单删掉`).toContain(p);
      expect(接了.test(readFileSync(join(根, p), "utf8")), `${p} 已经接了起算日，从不截清单删掉`).toBe(false);
    }
  });

  it("全站只有一个取条件函数：没有别处自己拼起算条件", () => {
    const 拼的 = 走(join(根, "src"))
      .map((f) => relative(根, f).split("\\").join("/"))
      .filter((p) => !/stats-start/.test(p))
      .filter((p) => /统计起算key/.test(readFileSync(join(根, p), "utf8")) && !/org-actions\.ts$/.test(p));
    expect(拼的).toEqual([]);
  });

  /** 函数级不截：同一文件里别的函数接了起算日，所以不能写进文件级「不截」表（会被判过期），在这里按函数写理由 */
  const 函数不截: Record<string, { 文件: string; 理由: string }> = {
    待回复主题of: { 文件: "src/lib/enterprise/coach-topic-db.ts", 理由: "首页「待回复主题」是待办提醒：数 = 要回复的件数、点开去最早那条，不是统计；截了会让起算前建档的待回复主题被藏起来、没人回" },
  };
  it.each(Object.keys(函数不截))("函数级不截：%s 写了理由，且函数体确实没接起算日", (名) => {
    const { 文件, 理由 } = 函数不截[名];
    expect(理由.length).toBeGreaterThanOrEqual(8);
    const 源 = readFileSync(join(根, 文件), "utf8");
    const 起 = 源.indexOf(`export async function ${名}(`);
    expect(起).toBeGreaterThan(-1);
    const 止 = 源.indexOf("\n}\n", 起);
    expect(接了.test(源.slice(起, 止))).toBe(false);
  });
});
