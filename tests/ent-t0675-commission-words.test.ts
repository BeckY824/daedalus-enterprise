/**
 * T-0675（T-0497 跟进）：开态提成卡文案。
 *   一、「谁能配每人提成比例」只在 lib/project-core/commission-rate-words.ts 一处定（T-0697 放开财务时只改那里）
 *   二、固定行说明自己不带括号（卡上外面已包一层「（…）」，不出双层括号）
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 固定行说明 } from "@/packs/finance/lib/commission";
import { 谁能配比例, 待配比例话, 只有谁能改话 } from "@/lib/project-core/commission-rate-words";

const 底价实际 = { 成交金额: 200000, 项目底价: 100000, 项目溢价: 100000, 底价提成: 2000, 溢价提成: 30000, 合计: 32000, 比例: { 底价比例: 2, 溢价比例: 30 }, 固定于: "x" };

describe("T-0675 一、谁能配比例一处定", () => {
  it("按人比例：总管理或财务能配（T-0697）", () => expect(谁能配比例).toBe("总管理或财务"));
  it("待配比例话 / 只有谁能改话 都跟着常量走", () => {
    expect(待配比例话).toContain(`由${谁能配比例}在「设置 → 提成比例 · 按人设置」里配`);
    expect(只有谁能改话).toBe(`只有${谁能配比例}能改`);
  });
  it("提成卡、按人设置页、开关说明都引用这一处，不再各写一句", () => {
    const 卡 = readFileSync("src/packs/finance/ui/projects/id/ProjectCommission.tsx", "utf8");
    const 设置 = readFileSync("src/packs/finance/ui/settings/seg/PerUserRates.tsx", "utf8");
    const 开关 = readFileSync("src/lib/enterprise/switch-table.ts", "utf8");
    expect(卡).toContain("待配比例话");
    expect(卡).not.toContain("由总管理在「设置");
    expect(设置).toContain("只有谁能改话");
    expect(设置).not.toContain("只有总管理能改");
    const 比例页 = readFileSync("src/packs/finance/ui/settings/seg/Rates.tsx", "utf8");
    const 库 = readFileSync("src/packs/finance/lib/commission-db.ts", "utf8");
    expect(比例页).toContain("只有总管理能改话");
    expect(比例页).not.toContain(">只有总管理能改<");
    expect(库).not.toContain('"只有总管理能改提成比例"');
    expect(开关).toContain("只有${谁能配比例}能改");
  });
});

describe("T-0675 二、固定行说明不带括号", () => {
  const 全 = [
    固定行说明({ 口径: "底价", 实际: 底价实际, 结算金额实际: null }),
    固定行说明({ 口径: "结算金额", 实际: 底价实际, 结算金额实际: null }),
    固定行说明({ 口径: "结算金额", 实际: null, 结算金额实际: { 成交金额: 1, 结算金额比例: 5, 合计: 1, 固定于: "x" } }),
    固定行说明({ 口径: "结算金额", 实际: null, 结算金额实际: { 成交金额: 1, 结算金额比例: null, 合计: 1, 固定于: "x" } }),
  ];
  it("四种说法都没有括号", () => { for (const s of 全) expect(s).not.toMatch(/[（）()]/); });
  it("换口径前的两种仍标清", () => { expect(全[1]).toContain("换口径前"); expect(全[3]).toContain("换口径前"); });
});
