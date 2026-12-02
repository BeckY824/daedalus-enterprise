import { expect, it } from "vitest";
import { AI明细行们 } from "@/app/(app)/settings/audit-ai-detail";

const 号 = "11111111-1111-1111-1111-111111111111";
it("ai_apply 补画像：写入人、时间、每项旧 → 新、状态，不露代码键名", () => {
  const 行 = AI明细行们({ action: "ai_apply", at: "2026-11-29T10:00:00.000Z", userName: "乙", detail: JSON.stringify({ 对象: "项目甲", 理由: "x", 画像: { 号, 项目: "p1", 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }, { 键: "productNeeds", 旧: ["A"], 新: ["A", "B"] }], 可撤: true } }) })!;
  const 全 = 行.join("\n");
  expect(行[0]).toContain("写入人：乙");
  expect(全).toContain("预算能力：— → 预算充足");
  expect(全).toContain("A → A、B");
  expect(全).toContain("可撤销");
  for (const 码 of ["budgetLevel", "画像", "true", 号, "可撤: "]) expect(全).not.toContain(码);
});
it("带了自动推进：写「不能撤销」", () => {
  const 全 = AI明细行们({ action: "ai_apply", at: "2026-11-29T10:00:00.000Z", userName: "乙", detail: JSON.stringify({ 画像: { 号, 项目: "p1", 写入: [{ 键: "budgetLevel", 旧: [], 新: ["x"] }], 可撤: false } }) })!.join("\n");
  expect(全).toContain("已自动推进了节点，整次不能撤");
});
it("ai_undo：撤销人、时间、每项从 → 退回、没退的项、方式", () => {
  const 全 = AI明细行们({ action: "ai_undo", at: "2026-11-29T11:00:00.000Z", userName: "乙", detail: JSON.stringify({ 号, 项目: "p1", 项目名: "项目甲", 撤销人: "u", 撤销人名: "乙", 撤销于: "2026-11-29T11:00:00.000Z", 方式: "逐项", 项们: [{ 键: "budgetLevel", 名: "预算能力", 从: ["预算充足"], 退回: [] }], 没退: [{ 键: "priceSense", 名: "价格感知", 原因: "写入后又改过" }] }) })!.join("\n");
  expect(全).toContain("撤销人：乙");
  expect(全).toContain("预算能力：预算充足 → —（已退回）");
  expect(全).toContain("价格感知：写入后又改过，没有退回");
  expect(全).toContain("逐项退回");
  expect(全).not.toContain("budgetLevel");
});
it("认不得的明细返回 null（照旧显示原始内容）", () => {
  expect(AI明细行们({ action: "ai_apply", at: "", userName: "", detail: JSON.stringify({ 对象: "x" }) })).toBeNull();
  expect(AI明细行们({ action: "ai_apply", at: "", userName: "", detail: "坏" })).toBeNull();
  expect(AI明细行们({ action: "update", at: "", userName: "", detail: "{}" })).toBeNull();
});

import { 状态句 } from "@/app/(app)/settings/audit-ai-detail";
it("状态行按实际可撤态写：转走 / 失权 / 带推进 / 全退 / 全改过不再写「可撤销」，可撤时照旧", () => {
  const 项 = [{ 键: "a" }, { 键: "b" }];
  const 基 = { 可撤: true, 只读: false, 画像项: 项, 项态: {} as Record<string, string> };
  expect(状态句(基)).toBe("已确认写入，可撤销 / 逐项退回");
  expect(状态句({ ...基, 项态: { a: "改过" } })).toBe("已确认写入，可撤销 / 逐项退回");
  expect(状态句({ ...基, 只读: true })).toMatch(/^已确认写入，不能撤（.*原因和下一步见上）$/);
  expect(状态句({ ...基, 项态: { a: "改过", b: "回原值" } })).toMatch(/不能撤.*原因和下一步见上/);
  // 只读且每项都已退回或改过：先写「每项…原因和下一步见上」（上面有每项的原因），不写「项目此刻已不在…」
  expect(状态句({ ...基, 只读: true, 项态: { a: "改过", b: "回原值" } })).toContain("每一项写入后都已退回或改过");
  expect(状态句({ ...基, 可撤: false })).toContain("整次不能撤");
  // 带自动推进的那次也带「原因和下一步见上」（上面灰字有找谁拖回）
  expect(状态句({ ...基, 可撤: false })).toMatch(/整次不能撤（原因和下一步见上）$/);
  expect(状态句({ ...基, 项态: { a: "已退", b: "已退" } })).toBe("已确认写入，已全部退回");
  for (const t of [{ ...基, 只读: true }, { ...基, 可撤: false }]) expect(状态句(t)).not.toContain("可撤销");
  // 传入实际态时替换明细里的老句
  const 行 = AI明细行们({ action: "ai_apply", at: "2026-11-29T10:00:00.000Z", userName: "乙", detail: JSON.stringify({ 画像: { 号, 项目: "p1", 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }] } }) }, 状态句({ ...基, 只读: true }))!;
  expect(行[行.length - 1]).toMatch(/^状态：已确认写入，不能撤/);
});
