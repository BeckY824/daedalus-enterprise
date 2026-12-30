import { describe, it, expect } from "vitest";
import { 提到几位, 分客, 按选定分 } from "@/packs/feishu/lib/feishu-two-customers";
import { 判沟通无意义 } from "@/lib/enterprise/tri-state-quota";
import { 首条默认字数 } from "@/lib/enterprise/not-counted-words";
import type { Proposal } from "@/lib/agent/proposals";

const 卡 = (kind: string, id: string | undefined, 名: string, content = "") =>
  ({ kind, customerId: id, customerName: 名, content }) as unknown as Proposal;
const 甲 = { id: "a", name: "编造公司甲" };
const 乙 = { id: "b", name: "编造公司乙" };
const 草 = (卡们: Proposal[]) => JSON.stringify(分客(卡们));

describe("T-1462 图里两位客户，只记选定那位", () => {
  const 两沟通 = [卡("add_followup", "a", 甲.name, "甲要报价"), 卡("add_followup", "b", 乙.name, "乙收到样品")];

  it("两张沟通：选谁记谁", () => {
    expect(按选定分(草(两沟通), 甲)).toMatchObject({ 另一位: true, 内容: "甲要报价" });
    expect(按选定分(草(两沟通), 乙)).toMatchObject({ 另一位: true, 内容: "乙收到样品" });
  });

  it("甲沟通 + 乙待办：选乙不带甲的话", () => {
    const d = 草([卡("add_followup", "a", 甲.name, "甲要报价"), 卡("add_plan", "b", 乙.name)]);
    expect(按选定分(d, 甲)).toMatchObject({ 另一位: true, 内容: "甲要报价" });
    expect(按选定分(d, 乙).内容).not.toContain("甲要报价");
  });

  it("只列了待办、没出沟通摘要：选定后的正文够字数、存得进去（待办再短也一样）", () => {
    const 事 = (id: string, 名: string, subject: string) => ({ ...卡("add_plan", id, 名), subject }) as unknown as Proposal;
    const 内容 = 按选定分(草([事("a", 甲.name, "寄册"), 事("b", 乙.name, "报价")]), 甲).内容;
    expect(内容).toMatch(/^聊到：寄册（/);
    expect(内容).not.toContain("报价");
    expect(判沟通无意义(内容, "WECHAT").无意义).toBe(false);
    expect([...内容].length).toBeGreaterThanOrEqual(首条默认字数);
  });

  it("选图里没有的丙：照旧", () => {
    expect(按选定分(草(两沟通), { id: "c", name: "编造公司丙" }).另一位).toBe(false);
  });

  it("同名、没写客户：不算两位", () => {
    expect(提到几位([卡("add_followup", "a", 甲.name), 卡("add_plan", "a2", 甲.name)])).toBe(false);
    expect(提到几位([卡("add_followup", "a", 甲.name), 卡("add_plan", undefined, "")])).toBe(false);
  });
});
