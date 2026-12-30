import { expect, it } from "vitest";
import { 项目名另写 } from "@/packs/board/lib/board-todos";

it("项目名和客户名一样（含首尾空格）只写一次；没有项目名不写", () => {
  expect(项目名另写({ customerName: "甲公司", projectName: "甲公司" })).toBeNull();
  expect(项目名另写({ customerName: "甲公司", projectName: " 甲公司 " })).toBeNull();
  expect(项目名另写({ customerName: "甲公司", projectName: null })).toBeNull();
  expect(项目名另写({ customerName: "甲公司" })).toBeNull();
  expect(项目名另写({ customerName: "甲公司", projectName: "二期改造" })).toBe("二期改造");
});
