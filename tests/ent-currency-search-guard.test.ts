import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
/* 币种下拉的值是 USD 这类代码、字是「USD 美元」：开了搜索却没写按字搜，输「美元」就一条都没有，回车会悄悄留着默认人民币 */
describe("币种下拉能按中文名搜", () => {
  it("开了 showSearch 的币种下拉都写了 optionFilterProp=\"label\"", () => {
    const 漏: string[] = [];
    for (const f of readdirSync("src", { recursive: true }) as string[]) {
      if (!f.endsWith(".tsx")) continue;
      for (const m of readFileSync(`src/${f}`, "utf8").matchAll(/<Select\b[^\n]*?\bshowSearch\b[^\n]*/g)) if (/币种选项|币项/.test(m[0]) && !/optionFilterProp|filterOption/.test(m[0])) 漏.push(`${f}: ${m[0].slice(0, 80)}`);
    }
    expect(漏).toEqual([]);
  });
});
