import { describe, expect, it } from "vitest";
import { 手机底栏格, 手机底栏开关 } from "@/lib/enterprise/mobile-tabs";

const 全 = ["/dashboard", "/overview", "/channels", "/pool", "/customers"];
const 取 = (路径: string, o: Partial<{ 开着: boolean; 左栏键: string[]; 要跟数: number }> = {}) =>
  手机底栏格({ 开着: true, 路径, 左栏键: 全, 客户叫法: "客户", ...o });

describe("手机底栏格", () => {
  it("开关 key 是字符串常量", () => expect(手机底栏开关).toBe("mobile-bottom-nav"));
  it("关着一格都没有", () => expect(取("/dashboard", { 开着: false })).toEqual([]));
  // 12-25 对线上修：改版时首尾对调过，按习惯点会点错，改回线上次序
  it("开着四格：待办 / 客户 / 速记 / 首页", () => {
    const g = 取("/overview");
    expect(g.map((x) => x.label)).toEqual(["待办", "客户", "速记", "首页"]);
    expect(g.map((x) => x.href)).toEqual(["/follow-ups/plans", "/customers", "/customers", "/dashboard"]);
    expect(g.some((x) => x.选中)).toBe(false);
  });
  it("速记格不跳页：带动作「挑客户速记」，别的格没有", () => {
    const g = 取("/overview");
    expect(g.filter((x) => x.动作).map((x) => x.key)).toEqual(["note"]);
  });
  it("待办角标：要跟条数；0、没给、负数、小数的处理；别的格没有角标", () => {
    expect(取("/overview", { 要跟数: 3 }).map((x) => x.角标)).toEqual([3, undefined, undefined, undefined]);
    for (const n of [0, undefined, -2]) expect(取("/overview", { 要跟数: n }).some((x) => x.角标 !== undefined)).toBe(false);
    expect(取("/overview", { 要跟数: 2.9 })[0].角标).toBe(2);
  });
  it("开关关着：有要跟也不出任何格", () => expect(取("/overview", { 开着: false, 要跟数: 5 })).toEqual([]));
  it("客户叫法跟业务配置", () => expect(手机底栏格({ 开着: true, 路径: "/", 左栏键: 全, 客户叫法: "学员" })[1].label).toBe("学员"));
  it("左栏没有客户入口的角色不给客户格、也不给速记格（速记去的是客户页）", () => expect(取("/dashboard", { 左栏键: ["/dashboard", "/invoicing"] }).map((x) => x.label)).toEqual(["待办", "首页"]));
  it("选中态", () => {
    const 亮 = (p: string) => 取(p).find((x) => x.选中)?.key;
    expect(亮("/dashboard")).toBe("home");
    expect(亮("/follow-ups/plans")).toBe("todo");
    expect(亮("/customers")).toBe("customers");
    expect(亮("/customers/abc")).toBe("customers");
    expect(亮("/projects/p1")).toBe("customers");
    expect(亮("/customers-x")).toBeUndefined();
    expect(亮("/settings")).toBeUndefined();
  });
});
