import { describe, expect, it } from "vitest";
import { 造领取闸, 菜单稳定毫秒 } from "@/lib/enterprise/pool-click-guard";

describe("公海领取防误点", () => {
  it("菜单刚动过的半秒内不接领取，过了才接", () => {
    const g = 造领取闸();
    g.菜单动了(1000);
    expect(g.可以领(1000 + 菜单稳定毫秒 - 1)).toBe(false);
    expect(g.可以领(1000 + 菜单稳定毫秒)).toBe(true);
  });
  it("一次领取没返回前不接第二次，返回后可再领", () => {
    const g = 造领取闸();
    expect(g.可以领(0)).toBe(true);
    expect(g.可以领(10_000)).toBe(false);
    g.领完了();
    expect(g.可以领(10_001)).toBe(true);
  });
  it("没开过菜单时直接可领", () => { expect(造领取闸().可以领(5)).toBe(true); });
});
