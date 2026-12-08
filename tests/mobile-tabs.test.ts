import { describe, expect, it } from "vitest";
import { 手机底栏格, 手机底栏开关 } from "@/lib/enterprise/mobile-tabs";

const 全 = ["/dashboard", "/overview", "/channels", "/pool", "/customers"];
const 取 = (路径: string, o: Partial<{ 开着: boolean; 左栏键: string[] }> = {}) =>
  手机底栏格({ 开着: true, 路径, 左栏键: 全, 客户叫法: "客户", ...o });

describe("手机底栏格", () => {
  it("开关 key 是字符串常量", () => expect(手机底栏开关).toBe("mobile-bottom-nav"));
  it("关着一格都没有", () => expect(取("/dashboard", { 开着: false })).toEqual([]));
  it("开着四格：待办 / 客户 / 速记 / 工作台", () => {
    const g = 取("/overview");
    expect(g.map((x) => x.label)).toEqual(["待办", "客户", "速记", "工作台"]);
    expect(g.map((x) => x.href)).toEqual(["/follow-ups/plans", "/customers", "/follow-ups/plans?new=1", "/dashboard"]);
    expect(g.some((x) => x.选中)).toBe(false);
  });
  it("客户叫法跟业务配置", () => expect(手机底栏格({ 开着: true, 路径: "/", 左栏键: 全, 客户叫法: "学员" })[1].label).toBe("学员"));
  it("左栏没有客户入口的角色不给客户格", () => expect(取("/dashboard", { 左栏键: ["/dashboard", "/invoicing"] }).map((x) => x.label)).toEqual(["待办", "速记", "工作台"]));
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
