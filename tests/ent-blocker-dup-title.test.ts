/** UI-1208f D2：卡点卡片标题和描述是同一句话时只写一次（清重复描述行） */
import { expect, it } from "vitest";
import { 标题重复 } from "@/app/(app)/projects/BlockerPanel";

it("相等、一句包含另一句（忽略空白）算重复；两句不同不算", () => {
  expect(标题重复("报价卡住", "报价卡住")).toBe(true);
  expect(标题重复("报价  卡住", " 报价 卡住 ")).toBe(true);
  expect(标题重复("报价卡住", "报价卡住，客户要再降 5%")).toBe(true);
  expect(标题重复("报价卡住，客户要再降 5%", "报价卡住")).toBe(true);
  expect(标题重复("报价卡住", "交期排不上")).toBe(false);
  expect(标题重复("", "")).toBe(true);
  expect(标题重复("有标题", "")).toBe(false);
});
