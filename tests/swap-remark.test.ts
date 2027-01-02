/** 首页 AI 改备注的卡换客户：备注按新那位重拼，不带前一位的、不盖新那位的；分不清就不让确认（实操 178 乙）。数据编造 */
import { describe, expect, it } from "vitest";
import { buildProposal, type Proposal } from "../src/lib/agent/proposals";
import { 换人重拼备注, 备注还差 } from "@/lib/agent/swap-remark";

const 备 = (value: string) => [{ field: "remark" as const, value }];
const 拼 = (v: string, 旧: string | undefined, 新: string) => 换人重拼备注(备(v), 旧 === undefined ? undefined : { remark: 旧 }, { remark: 新 })[0].value;
const 卡 = (value: string, 现: string) => ({ id: "x", kind: "update_customer", customerId: "c2", customerName: "星河", reason: "", 换自: "c1", changes: 备(value), 现值: { remark: 现 } }) as Proposal;

describe("分得清：去掉前一位的，接在新那位后面", () => {
  it.each([
    ["原备注在前", "甲的老备注；偏好月结", "甲的老备注", "乙的老备注", "乙的老备注\n偏好月结"],
    ["原备注在后", "偏好月结\n甲的老备注", "甲的老备注", "乙的老备注", "乙的老备注\n偏好月结"],
    ["新那位没备注", "甲的老备注；偏好月结", "甲的老备注", "", "偏好月结"],
    ["前一位没备注", "偏好月结", "", "乙的老备注", "乙的老备注\n偏好月结"],
    ["原备注以句号结尾、直接接着写", "甲的老备注。偏好月结", "甲的老备注。", "乙的老备注", "乙的老备注\n偏好月结"],
    ["单独一行的「原备注：」字头一起去掉", "原备注：\n甲的老备注\n偏好月结", "甲的老备注", "乙的老备注", "乙的老备注\n偏好月结"],
    ["换行写法不同", "甲一\r\n甲二\r\n偏好月结", "甲一\n甲二", "乙的老备注", "乙的老备注\n偏好月结"],
  ])("%s", (_名, v, 旧, 新, 要) => expect(拼(v, 旧, 新)).toBe(要));
  it("连着换不越积越多；换回去 = 那位原备注 + 新内容", () => {
    const 去 = 拼("甲的老备注；偏好月结", "甲的老备注", "乙的老备注");
    expect(拼(去, "乙的老备注", "丙的老备注")).toBe("丙的老备注\n偏好月结");
    expect(拼(去, "乙的老备注", "甲的老备注")).toBe("甲的老备注\n偏好月结");
  });
});

describe("分不清：放新那位原样、不带前一位一个字，且不让确认", () => {
  it.each([
    ["改写过", "甲老备注改写过，偏好月结", "甲的老备注"],
    ["夹在中间", "先说；甲的老备注；后说", "甲的老备注"],
    ["首尾各一遍", "甲的老备注；偏好月结；甲的老备注", "甲的老备注"],
    ["又重复其中一句", "甲一句\n甲二句\n偏好月结，甲二句", "甲一句\n甲二句"],
    ["字头碰巧一样", "重要客户", "重"],
    ["没有旧现值", "偏好月结", undefined],
  ])("%s", (_名, v, 旧) => {
    expect(拼(v, 旧, "乙的老备注")).toBe("乙的老备注");
    expect(备注还差(卡(拼(v, 旧, "乙的老备注"), "乙的老备注"))).toBeTruthy();
  });
  it("分不清后再换一位：仍不让确认；换回最初那位 = 还原最初写的", () => {
    const 乙 = 拼("甲老备注改写过，偏好月结", "甲的老备注", "乙的老备注");
    expect(备注还差(卡(拼(乙, "乙的老备注", "丙的老备注"), "丙的老备注"))).toBeTruthy();
    const 回 = 换人重拼备注(备(乙), { remark: "乙的老备注" }, { remark: "甲的老备注" }, { changes: 备("甲老备注改写过，偏好月结"), 现值: { remark: "甲的老备注" } });
    expect(回[0].value).toBe("甲老备注改写过，偏好月结");
  });
  it("人改了字就放开；两边都空也算没写；别的格不受影响", () => {
    expect(备注还差(卡("乙的老备注，偏好月结", "乙的老备注"))).toBeNull();
    expect(备注还差(卡("", ""))).toBeTruthy();
    expect(备注还差({ ...卡("", ""), changes: [{ field: "name", value: "新名" }] } as Proposal)).toBeNull();
    expect(换人重拼备注([{ field: "name", value: "新名" }], { remark: "甲" }, { remark: "乙" })).toEqual([{ field: "name", value: "新名" }]);
  });
});

describe("长备注", () => {
  it("800 字的备注确认时不被截短；超过 2000 字不让确认", () => {
    const 长 = "字".repeat(800) + "\n偏好月结";
    const r = buildProposal("x", "update_customer", { id: "c2", name: "星河" }, { changes: 备(长), reason: "x" }, { sources: [], fields: [], grades: [] } as never);
    expect(r.ok && r.proposal.kind === "update_customer" && r.proposal.changes[0].value).toBe(长);
    expect(备注还差(卡("字".repeat(2001), "乙"))).toContain("2000");
    const 超 = buildProposal("x", "update_customer", { id: "c2", name: "星河" }, { changes: 备("字".repeat(2001)), reason: "x" }, { sources: [], fields: [], grades: [] } as never);
    expect(超).toEqual({ ok: false, error: expect.stringContaining("2000") }); // 当场退回，不悄悄截掉尾巴
  });
  it("没换过人的卡：备注照抄原样不拦（一张卡改两格时常见）", () => {
    expect(备注还差({ ...卡("乙的老备注", "乙的老备注"), 换自: undefined } as Proposal)).toBeNull();
  });
});
