/**
 * 换客户（独立审查建议）的纯状态用例，数据编造、不碰时钟：
 *  ① 草稿对得上：确认那一刻草稿里的编号 / 现值和状态里「现」不是同一位就不写
 */
import { describe, expect, it } from "vitest";
import { 初始状态, 归约, 草稿对得上, type 事件, type 换人态 } from "../src/lib/swap-state";

const 跑 = (s: 换人态, ...es: 事件[]) => es.reduce(归约, s);
const 沟通 = () => 初始状态([{ id: "p1", kind: "add_followup", customerId: "c1" }]);
const 到候选 = (s: 换人态) => 归约(s, { 类: "候选到", id: "p1", 文们: { c1: "星河 · NO.00001", c2: "星河 · NO.00002" } });

describe("① 草稿对得上", () => {
  it("编号和现一致 = 对得上；换人落定后草稿还是旧那位 = 对不上", () => {
    let s = 到候选(初始状态([{ id: "p1", kind: "add_plan", customerId: "c1" }]));
    expect(草稿对得上(s, "p1", { customerId: "c1" })).toBe(true);
    s = 归约(s, { 类: "选人", 来自: "p1", 目标: "c2", 文: "x", 令: 1 });
    expect(s.卡们[0].现).toBe("c2");
    expect(草稿对得上(s, "p1", { customerId: "c1" })).toBe(false);
    expect(草稿对得上(s, "p1", { customerId: "c2" })).toBe(true);
  });
  it("现值：状态里取到的新现值和草稿里的不一样 = 对不上", () => {
    let s = 到候选(初始状态([{ id: "p1", kind: "set_status", customerId: "c1" }]));
    s = 跑(s, { 类: "选人", 来自: "p1", 目标: "c2", 文: "x", 令: 1 }, { 类: "现值到", id: "p1", 令: 1, 值: { followStatus: "新状态" } });
    expect(s.卡们[0].现).toBe("c2");
    expect(草稿对得上(s, "p1", { customerId: "c2", 现值: { followStatus: "旧状态" } })).toBe(false);
    expect(草稿对得上(s, "p1", { customerId: "c2", 现值: { followStatus: "新状态" } })).toBe(true);
  });
  it("不在状态里的卡不拦", () => {
    expect(草稿对得上(初始状态([]), "zz", { customerId: "c1" })).toBe(true);
  });
});
