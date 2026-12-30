/** T-1117：复盘「沟通」页签三处分页的总条数走千分位（卡头、表格里的数原来就带）。 */
import "./helpers/ent-off"; // 照没开企业版写的
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

it.each(["BoardTalks", "BoardEffTalk", "BoardTopics"])("%s 的「共 N 条」带千分位", (f) => {
  expect(readFileSync(path.resolve("src/app/(app)/overview", `${f}.tsx`), "utf8")).toContain("showTotal={(n) => `共 ${千分(n)} 条`}");
});
