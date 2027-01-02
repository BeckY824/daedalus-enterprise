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
  /^src\/packs\/(board|channels)\/ui\/(overview\/)?[^/]+\.tsx?$/,
  /^src\/packs\/(board|channels)\/lib\/[^/]+-db\.ts$/,
  /^src\/lib\/enterprise\/home-cards-db\.ts$/,
  /^src\/lib\/(biz-core|project-core)\/blocker\.ts$/,
  /^src\/lib\/agent\/report-run\.ts$/,
  /^src\/packs\/coach\/lib\/coach-topic-db\.ts$/,
  /^src\/lib\/agent\/tools\.ts$/,
  /^src\/lib\/biz-core\/coach-scope-stats\.ts$/,
  /^src\/lib\/enterprise\/(reply-overdue-stats|repeat-inquiry-v1-board)\.ts$/,
];
const 数数 = /\.(count|groupBy|aggregate)\(|COUNT\(\*\)|count\(\*\)/;
const 接了 = /统计起算条件\(|统计起算客户条件\(|统计起算沟通条件\(|投入起算条件读\(/;

/** 不截的清单：相对路径 → 理由（提醒 / 待办 / 回收 / 权限这类动作不是统计；有数字显示的写清楚为什么） */
const 不截: Record<string, string> = {
  "src/lib/enterprise/reply-overdue-stats.ts": "超时未回复提醒的内部计数（提醒动作，数的是提醒表行数，不是业务统计）",
  "src/lib/enterprise/repeat-inquiry-v1-board.ts": "重复咨询待选 / 待审批：待办提醒，数 = 要办的件数，不截",
  "src/packs/board/ui/overview/import-batches.ts": "只列库里有哪些导入批次给下拉用，不显示数",
  "src/lib/biz-core/coach-scope-stats.ts": "只给统计包一层「按未收窄范围算」的权限壳，自己不数数",
};

const 全部入口 = 走(join(根, "src"))
  .map((f) => relative(根, f).split("\\").join("/"))
  .filter((p) => 统计入口文件们.some((r) => r.test(p)));

describe("起算日全站统计入口守卫", () => {
  it("守卫自己没失效：统计入口至少扫到一批", () => {
    expect(全部入口.length).toBeGreaterThan(8);
    expect(统计入口文件们.filter((r) => !全部入口.some((p) => r.test(p))).map(String), "这几条位置一份文件也对不上：搬走了要跟着改").toEqual([]);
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
    待回复主题of: { 文件: "src/packs/coach/lib/coach-topic-db.ts", 理由: "首页「待回复主题」是待办提醒：数 = 要回复的件数、点开去最早那条，不是统计；截了会让起算前建档的待回复主题被藏起来、没人回" },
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

  /**
   * 函数级清单（245-9）：tools.ts（按工具名）、review-extras-db.ts、eff-talk-db.ts（按函数名）里读库的单元，
   * 要么本体接了统一取条件函数（含 读统计起算日），要么在下面登记「不截的理由」。新增取数函数没登记 = 红。
   */
  const 单元切法: Record<string, RegExp> = {
    "src/lib/agent/tools.ts": /^ {4}name: "([^"]+)"/,
    "src/packs/board/lib/review-extras-db.ts": /^(?:export )?(?:async )?function (\S+?)\(|^(?:export )?const (\S+?) = (?:async )?\(/,
    "src/packs/board/lib/eff-talk-db.ts": /^(?:export )?(?:async )?function (\S+?)\(|^(?:export )?const (\S+?) = (?:async )?\(/,
  };
  const 读库 = /\.(count|groupBy|aggregate|findMany)\(/;
  const 单元接了 = /统计起算条件\(|统计起算客户条件\(|统计起算沟通条件\(|投入起算条件读\(|读统计起算日\(/;
  const 函数清单不截: Record<string, string> = {
    "src/lib/agent/tools.ts#get_customer": "读单个客户的档案和记录：看的是一位具体的人，不是统计，没有总数",
    "src/lib/agent/tools.ts#get_my_plans": "我的待办计划：提醒类，列出的条数就是要办的件数，不截",
    "src/lib/agent/tools.ts#list_channels": "渠道名单：渠道自己的列表，渠道看板的数在 channel-*-db 里接了起算",
    "src/lib/agent/tools.ts#list_leads": "线索名单：线索是还没建档的条目，起算日只管客户 / 项目建档日",
    "src/lib/agent/tools.ts#list_contracts": "签约列表：按签约日列出，签约金额统计走 query_metric（已接）；这里是明细",
    "src/lib/agent/tools.ts#list_users": "成员名单：人员目录，不是业务统计",
    "src/lib/agent/tools.ts#say_read_only": "切分尾部的辅助函数（不是工具），没有业务计数",
    "src/packs/board/lib/review-extras-db.ts#叫们": "按 id 查姓名的辅助取数，不数业务数字",
  };
  const 单元们 = Object.entries(单元切法).flatMap(([文件, 正则]) => {
    const 组: Record<string, string[]> = {};
    let 当前: string | null = null;
    for (const 行 of readFileSync(join(根, 文件), "utf8").split("\n")) {
      const m = 正则.exec(行);
      if (m) { 当前 = m.slice(1).find(Boolean) ?? null; if (当前) 组[当前] ??= []; }
      if (当前) 组[当前].push(行);
    }
    return Object.entries(组).filter(([, 行们]) => 读库.test(行们.join("\n"))).map(([名, 行们]) => ({ 键: `${文件}#${名}`, 接了: 单元接了.test(行们.join("\n")) }));
  });
  it("函数级：读库的取数单元要么接了起算日，要么登记了理由（新加的没登记就红）", () => {
    expect(单元们.length).toBeGreaterThan(15);
    const 没着落 = 单元们.filter((u) => !u.接了 && !(u.键 in 函数清单不截)).map((u) => u.键);
    expect(没着落, "这些取数函数没接起算日、也没登记不截的理由").toEqual([]);
  });
  it("函数级清单没有过期条目（函数没了 / 其实接了 / 理由太短）", () => {
    for (const [键, 理由] of Object.entries(函数清单不截)) {
      const u = 单元们.find((x) => x.键 === 键);
      expect(u, `${键} 已不是读库单元，从清单删掉`).toBeDefined();
      expect(u!.接了, `${键} 已接起算日，从清单删掉`).toBe(false);
      expect(理由.length).toBeGreaterThanOrEqual(8);
    }
  });
});
