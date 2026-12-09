/**
 * E-1006 线索验证时限 30/60/90 + 创建人代判（lib/project/lead-verify-creator.ts）。
 * 纯函数用例：节拍（含夜里顺延）、代判人兜底。用固定注入时刻（2000 年周一，北京时间），期望值按输入推算。
 */
import { describe, it, expect } from "vitest";
import { 该发哪拍, 解析代判人, 步起点 } from "@/lib/project/lead-verify-creator";
import type { 组织 } from "@/lib/enterprise/org";

const 京 = (s: string) => new Date(`${s}:00+08:00`);
const 周一 = "2000-03-06";
const 分 = 60_000;

describe("P-线索-05 节拍 30 / 60 / 90", () => {
  const 起 = 京(`${周一} 10:00`);
  it("白天：起钟 +30 / 30 发出 +30 / 60 发出 +30", () => {
    expect(该发哪拍(起, {}, new Date(起.getTime() + 29 * 分))).toBeNull();
    expect(该发哪拍(起, {}, new Date(起.getTime() + 30 * 分))).toBe("30");
    const t30 = new Date(起.getTime() + 30 * 分);
    expect(该发哪拍(起, { 30: t30 }, new Date(t30.getTime() + 29 * 分))).toBeNull();
    expect(该发哪拍(起, { 30: t30 }, new Date(t30.getTime() + 30 * 分))).toBe("60");
    const t60 = new Date(t30.getTime() + 30 * 分);
    expect(该发哪拍(起, { 30: t30, 60: t60 }, new Date(t60.getTime() + 30 * 分))).toBe("90");
    expect(该发哪拍(起, { 30: t30, 60: t60, 90: new Date(t60.getTime() + 30 * 分) }, new Date(t60.getTime() + 99 * 分))).toBeNull();
  });
  it("夜里顺延：21:40 进入 → 08:30 / 09:00 / 09:30", () => {
    const 夜起 = 京(`${周一} 21:40`);
    const 次日 = "2000-03-07";
    expect(该发哪拍(夜起, {}, 京(`${次日} 08:29`))).toBeNull();
    expect(该发哪拍(夜起, {}, 京(`${次日} 08:30`))).toBe("30");
    const t30 = 京(`${次日} 08:30`);
    expect(该发哪拍(夜起, { 30: t30 }, 京(`${次日} 08:59`))).toBeNull();
    expect(该发哪拍(夜起, { 30: t30 }, 京(`${次日} 09:00`))).toBe("60");
    const t60 = 京(`${次日} 09:00`);
    expect(该发哪拍(夜起, { 30: t30, 60: t60 }, 京(`${次日} 09:29`))).toBeNull();
    expect(该发哪拍(夜起, { 30: t30, 60: t60 }, 京(`${次日} 09:30`))).toBe("90");
  });
  it("夜里不执行：22:30 什么都不做", () => {
    expect(该发哪拍(京(`${周一} 10:00`), {}, 京(`${周一} 22:30`))).toBeNull();
  });
});

type 员 = { 角色们: string[]; managerId: string | null };
function 造组织(成员: Record<string, 员>, 离职上级: Record<string, string> = {}): 组织 {
  return {
    成员: new Map(Object.entries(成员).map(([id, m]) => [id, { id, 角色们: m.角色们, managerId: m.managerId, dottedManagerId: null, 业务线们: [], 部门: null }])),
    部门: new Map(), 离职上级: new Map(Object.entries(离职上级)),
  } as unknown as 组织;
}

describe("P-线索-08 代判人兜底", () => {
  const 总: 员 = { 角色们: ["director"], managerId: null };
  it("创建人在职、不是被等的 → 创建人", () => {
    const org = 造组织({ c: { 角色们: ["market"], managerId: "m" }, m: { 角色们: ["market_mgr"], managerId: null }, s: { 角色们: ["sales"], managerId: null }, d: 总 });
    expect(解析代判人(org, "c", ["s"])).toEqual({ 人们: ["c"], 称: "创建人" });
  });
  it("创建人就是被等的 → 直属上级；上级也没有 → 总管理", () => {
    const org = 造组织({ c: { 角色们: ["market"], managerId: "m" }, m: { 角色们: ["market_mgr"], managerId: null }, d: 总 });
    expect(解析代判人(org, "c", ["c"])).toEqual({ 人们: ["m"], 称: "直属上级" });
    const 无上级 = 造组织({ c: { 角色们: ["market"], managerId: null }, d: 总 });
    expect(解析代判人(无上级, "c", ["c"])).toEqual({ 人们: ["d"], 称: "总管理" });
  });
  it("创建人离职 → 离职前直属上级（在职）；上级也不在职 → 总管理", () => {
    const org = 造组织({ m: { 角色们: ["market_mgr"], managerId: null }, d: 总 }, { c: "m" });
    expect(解析代判人(org, "c", ["s"])).toEqual({ 人们: ["m"], 称: "直属上级" });
    const 上也走 = 造组织({ d: 总 }, { c: "m" });
    expect(解析代判人(上也走, "c", ["s"])).toEqual({ 人们: ["d"], 称: "总管理" });
  });
});

describe("步起点", () => {
  it("初判 = 验证行 updatedAt，没有行 = 建出来的时刻；终判走异议 = ackedAt", () => {
    const a = new Date(1), b = new Date(2);
    expect(步起点("销售初判", null, a)).toEqual(a);
    expect(步起点("销售初判", { verifiedAt: null, reviewedAt: null, ackedAt: null, salesAck: null, updatedAt: b }, a)).toEqual(b);
    expect(步起点("总管理终判", { verifiedAt: a, reviewedAt: null, ackedAt: b, salesAck: "提交异议" }, null)).toEqual(b);
    expect(步起点("总管理终判", { verifiedAt: a, reviewedAt: null, ackedAt: b, salesAck: null }, null)).toEqual(a);
  });
});
