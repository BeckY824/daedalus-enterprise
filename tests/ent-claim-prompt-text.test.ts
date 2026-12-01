import { describe, expect, it } from "vitest";
import { 只是限时句 } from "@/lib/enterprise/claim-prompt-text";

describe("建档后提示：限时句是告知、夹别的话仍警告", () => {
  it("只有限时句（单条 / 批量 / 多组）算纯告知", () => {
    expect(只是限时句("请在 今天 13:30 前记录一条有效沟通")).toBe(true);
    expect(只是限时句("3 个线索项目请在 今天 13:30 前各记录一条有效沟通")).toBe(true);
    expect(只是限时句("1 个线索项目请在 今天 13:30 前记录一条有效沟通；2 个线索项目请在 明天（12-02）08:30 前各记录一条有效沟通")).toBe(true);
  });
  it("没放进公海的警告拼上限时句，仍是警告", () => {
    expect(只是限时句("项目先建在你名下，没放进公海：持有已满；请在 今天 13:30 前记录一条有效沟通")).toBe(false);
  });
  it("空 / 别的提示不算", () => {
    expect(只是限时句("")).toBe(false);
    expect(只是限时句("已建好")).toBe(false);
  });
});
