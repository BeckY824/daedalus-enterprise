/**
 * 1212A-70ui 手选分配方向和客户业务线标签相反（E-1245 / 1212A-70d）：前端不让选相反那条线，并写明原因。
 *   - 一位客户标内贸：外贸不能选，写「这位客户标的是内贸」；标外贸反之；没标：两条都能选
 *   - 批量都标同一条线：相反那条不能选，写「选中的 N 位客户标的都是…」
 *   - 批量混着两条线：两条都不能选，写清各几位、请按业务线分开转
 *   - 文案里不出现代码词
 */
import { describe, expect, it } from "vitest";
import { 方向限制 } from "@/lib/enterprise/direction-label";

describe("手选方向和标签相反", () => {
  it("一位标内贸：外贸被拦、内贸能选", () => {
    const r = 方向限制({ 内贸: 1, 外贸: 0 });
    expect(r.拦.外贸).toBe("这位客户标的是内贸");
    expect(r.拦.内贸).toBeNull();
    expect(r.唯一线).toBe("内贸");
  });
  it("一位标外贸：内贸被拦、外贸能选", () => {
    const r = 方向限制({ 内贸: 0, 外贸: 1 });
    expect(r.拦.内贸).toBe("这位客户标的是外贸");
    expect(r.拦.外贸).toBeNull();
    expect(r.唯一线).toBe("外贸");
  });
  it("没标：两条都能选", () => {
    const r = 方向限制({ 内贸: 0, 外贸: 0 });
    expect(r.拦).toEqual({ 内贸: null, 外贸: null });
    expect(r.唯一线).toBeNull();
    expect(r.混话).toBeNull();
  });
  it("批量都标外贸 3 位：内贸被拦，话里写 3 位", () => {
    const r = 方向限制({ 内贸: 0, 外贸: 3 });
    expect(r.拦.内贸).toBe("选中的 3 位客户标的都是外贸");
    expect(r.拦.外贸).toBeNull();
  });
  it("批量混着两条线：两条都拦，写清各几位、请分开转", () => {
    const r = 方向限制({ 内贸: 2, 外贸: 1 });
    expect(r.混话).toBe("选中的客户里标内贸 2 位、外贸 1 位，分配方向只能选一条线，请按业务线分开转");
    expect(r.拦.内贸).toBe(r.混话);
    expect(r.拦.外贸).toBe(r.混话);
    expect(r.唯一线).toBeNull();
  });
  it("混着两条线的同时还有没标的，没标的不计入各几位", () => {
    const r = 方向限制({ 内贸: 1, 外贸: 1 });
    expect(r.混话).toContain("内贸 1 位、外贸 1 位");
  });
  it("文案不带代码词", () => {
    for (const d of [{ 内贸: 1, 外贸: 0 }, { 内贸: 0, 外贸: 4 }, { 内贸: 2, 外贸: 5 }]) {
      const r = 方向限制(d);
      for (const t of [r.拦.内贸, r.拦.外贸, r.混话]) if (t) expect(t).not.toMatch(/bizLine|null|undefined|owner|id\b/i);
    }
  });
});
