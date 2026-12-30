/**
 * 1214A-04 件 4：能力打分卡里三个「放弃修改」按钮（公司默认权重 / 按人一套 / 参与方）各用自己的编号，
 * 不再共用 business.act.skillscorecard1；注册表登记新编号，且都挂「需能力: skill-score」（打分关着搜不到）。
 * 源码 + 注册表纯读，不连库、不用时钟。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { 设置项们 } from "@/lib/enterprise/settings-registry";

const 源 = fs.readFileSync("src/packs/coach/ui/settings/SkillScoreCard.tsx", "utf8");

describe("1214A-04 能力打分卡「放弃修改」编号", () => {
  const 编号们 = [...源.matchAll(/data-set-id="(business\.act\.skillscorecard\d+)"[^>]*>放弃修改</g)].map((m) => m[1]);
  it("三个放弃修改按钮三个不同编号", () => {
    expect(编号们).toHaveLength(3);
    expect(new Set(编号们).size).toBe(3);
  });
  it("三个编号都在注册表里，名字「放弃修改」、需能力 skill-score、锚等于编号", () => {
    for (const id of 编号们) {
      const 项 = 设置项们.find((x) => x.id === id);
      expect(项, id).toBeTruthy();
      expect(项!.名).toBe("放弃修改");
      expect(项!.锚).toBe(id);
      expect(项!.需能力).toContain("skill-score");
    }
  });
  it("注册表里 id 不重复", () => {
    const ids = 设置项们.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
