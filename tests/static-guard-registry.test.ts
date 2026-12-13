/**
 * 「登记类守卫」必须在 hooks/static-guards.txt 整档里（1214A-10，来自 1213A 全套红 3 次都是这类）。
 *
 * 背景：新增查询 / 新表 / 新读写处 / 新列表页要同步登记的守卫，原先散在各用例里，有的连着库、有的没进整档，
 * 只在 CI 全套才红，一次白等 25–60 分钟。现在约定：
 *   1. 文件名以 guard- 开头的用例，一律是「读源码 / schema、不连库」的登记类守卫，必须在整档里；
 *   2. 下面「登记类」清单里点名的老守卫（one-table、sync-tables 等）也必须在整档里；
 *   3. 整档里写的文件都得存在。
 * 新加这类守卫：文件名带 guard- 前缀（或补进下面清单），再把路径写进 hooks/static-guards.txt，否则这里先红。
 * 先红后绿的例子：下面「漏登的」函数用假数据钉住——传一个没进清单的 guard- 文件就返回它。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

/** 老的登记类守卫（文件名没有 guard- 前缀）。新增 / 改名要同步这里。 */
const 登记类 = [
  "tests/one-table.test.ts", // 新列表页 / 不算列表页的名单
  "tests/sync-tables.test.ts", // 新表要进同步表 / 不同步表，指人的列要进改身份清单
  "tests/field-coverage.test.ts", // 字段覆盖
  "tests/settings-registry.test.ts", // 设置项 id 登记
  "tests/ent-settings-global-search-guard.test.ts", // 设置页搜索词登记
  "tests/capability-new-key-guard.test.ts", // 新能力开关键登记
  "tests/capability-guard.test.ts", // 企业版() 计数基线
];

/** guard- 前缀但不进整档的（写明原因；整档要求几秒跑完）。 */
const 例外: Record<string, string> = {
  "tests/guard-client-no-capability.test.ts": "esbuild 打包全部客户端入口，单跑约 80 秒，留给全套 / CI",
};

function 漏登的(用例们: string[], 清单: string[]): string[] {
  const 有 = new Set(清单);
  return 用例们.filter((f) => !(f in 例外) && (/^tests\/guard-[^/]+\.test\.ts$/.test(f) || 登记类.includes(f)) && !有.has(f)).sort();
}

const 整档 = fs
  .readFileSync(path.join(ROOT, "hooks/static-guards.txt"), "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));

describe("登记类守卫都在静态守门整档里", () => {
  it("漏登的判定（假数据）：guard- 前缀或登记类清单里的文件不在整档就被点名，在的不点名", () => {
    expect(漏登的(["tests/guard-new-thing.test.ts"], ["tests/other.test.ts"])).toEqual(["tests/guard-new-thing.test.ts"]);
    expect(漏登的(["tests/guard-new-thing.test.ts"], ["tests/guard-new-thing.test.ts"])).toEqual([]);
    expect(漏登的(["tests/one-table.test.ts"], [])).toEqual(["tests/one-table.test.ts"]);
    expect(漏登的(["tests/ordinary.test.ts"], [])).toEqual([]);
  });

  it("tests/ 里每个 guard-*.test.ts 和登记类清单里的文件都写进了 hooks/static-guards.txt", () => {
    const 用例们 = fs.readdirSync(path.join(ROOT, "tests")).filter((f) => f.endsWith(".test.ts")).map((f) => `tests/${f}`);
    expect(漏登的([...用例们, ...登记类.filter((f) => !用例们.includes(f))], 整档), "新加的登记类守卫要把路径写进 hooks/static-guards.txt").toEqual([]);
  });

  it("整档里写的文件都存在（改名 / 删了要同步删这里）", () => {
    expect(整档.filter((f) => !fs.existsSync(path.join(ROOT, f)))).toEqual([]);
  });
});
