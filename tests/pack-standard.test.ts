/** 插口标准（docs/插口标准.md）和代码对得上：插口名、装配口文件、五个包的三处登记、文档点名的检查文件 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 包表 } from "@/lib/pack-tables";
import { 读没装 } from "@/lib/packs-off";
import { 包要看 } from "@/packs/needs";

const 根 = path.resolve(__dirname, "..");
const 读 = (p: string) => readFileSync(path.join(根, p), "utf8");
const 文 = 读("docs/插口标准.md");
const 槽 = 读("src/lib/pack-slots.ts");

/** 文档里 <!-- 名单:X --> 到 <!-- /名单 --> 之间表格的第一列（反引号里的） */
function 名单(名: string): string[] {
  const 段 = 文.split(`<!-- 名单:${名} -->`)[1]?.split("<!-- /名单 -->")[0] ?? "";
  return [...段.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]);
}
const 导出 = [...槽.matchAll(/^export (?:type|(?:async )?function|const|interface) ([\p{L}\p{N}_]+)/gmu)].map((m) => m[1])
  .concat([...槽.matchAll(/^export type \{ ([^}]+) \};/gm)].flatMap((m) => m[1].split(",").map((x) => x.trim()))); // 转出的也算（包名 定义在 packs-off.ts）
/** 带「包: 包名」字段的类型 = 登记表插口 */
const 登记型 = 槽.split(/^(?=export )/m).filter((段) => /^ {2}包: 包名;/m.test(段)).map((段) => /^export type ([\p{L}\p{N}_]+)/u.exec(段)?.[1]);
const 五包 = [...读("src/lib/packs-off.ts").match(/^const 全部包 = \[(.+)\] as const;/m)![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]); // 包名 这个类型就是从它来的
const 排 = (x: readonly string[]) => [...x].sort();

describe("插口标准和代码对得上", () => {
  it("src/lib/pack-slots.ts 的导出和文档两张名单一一对应", () => {
    const 列了 = [...名单("插口"), ...名单("料")];
    expect(导出.filter((x) => !列了.includes(x)), "新插口没写进标准：补 docs/插口标准.md「插口表一：登记表」；只是插口用的料，补「插口用的类型」").toEqual([]);
    expect(列了.filter((x) => !导出.includes(x)), "标准里列了、src/lib/pack-slots.ts 里没有：从 docs/插口标准.md 删掉或改名").toEqual([]);
    expect(列了.length, "同一个名字只列一次").toBe(new Set(列了).size);
    expect(排(名单("插口")), "带「包: 包名」字段的类型要列在「插口表一：登记表」，别的不列在那").toEqual(排(登记型 as string[]));
  });

  it("src/packs 根下的装配文件和「插口表二」一一对应", () => {
    const 现 = readdirSync(path.join(根, "src/packs")).filter((f) => /\.tsx?$/.test(f) && !["installed.ts", "needs.ts"].includes(f));
    expect(排(名单("装配")), "src/packs 根下加了、删了装配文件：改 docs/插口标准.md「插口表二：装配口」").toEqual(排(现));
  });

  it("五个包在装机清单、包表、包要看都登记了", () => {
    expect(五包.length).toBeGreaterThanOrEqual(5);
    const 清单 = 读没装(五包.join(","));
    expect(清单.不认得, "装机清单（src/lib/packs-off.ts 的 全部包）漏了包").toEqual([]);
    expect(排([...清单.没装])).toEqual(排(五包));
    expect(排(Object.keys(包表)), "包表（src/lib/pack-tables.ts）和 包名 对不上").toEqual(排(五包));
    expect(排(Object.keys(包要看)), "包要看（src/packs/needs.ts）和 包名 对不上").toEqual(排(五包));
  });

  it("每节都写了哪个检查拦，点名的文件都在", () => {
    const 节们 = 文.split(/^## /m).slice(1);
    expect(节们.filter((s) => !/^检查：.*(tests\/|无)/m.test(s)).map((s) => s.split("\n")[0]), "这些节缺「检查：」行").toEqual([]);
    const 点名 = [...new Set([...文.matchAll(/tests\/[^\s`）)、，；:|]+?\.(?:tsx?|json)/g)].map((m) => m[0]))];
    expect(点名.length).toBeGreaterThan(5);
    expect(点名.filter((f) => !existsSync(path.join(根, f))), "标准点名的检查文件不在了：补回来，或改 docs/插口标准.md 换成现在拦它的检查").toEqual([]);
  });

  it("文档点名的源文件都在", () => {
    const 点名 = [...new Set([...文.matchAll(/src\/[^\s`）、，；:|<>]+?\.tsx?/g)].map((m) => m[0]))];
    expect(点名.filter((f) => !existsSync(path.join(根, f)))).toEqual([]);
  });
});
