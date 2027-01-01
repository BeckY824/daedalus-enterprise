/**
 * 持有上限「按业务线设」的口子（lib/project-core/org-rules.ts 公海.按线上限）：默认不启用、设置页没有入口。
 * 没启用 / 没设这条线 / 没给业务线，取值都等于按人设（每人上限 → 默认上限）的值；启用且设了这条线才取线上的。
 */
import { describe, it, expect } from "vitest";
import { 规整组织规则, 合上改动, 持有上限of, 默认组织规则 } from "@/lib/project-core/org-rules";

const 开 = (公海: Record<string, unknown>) => 规整组织规则({ 公海: { 持有上限开: true, 默认上限: 30, 每人上限: { 甲: 500, 乙: 200 }, ...公海 } });

describe("持有上限 按业务线设（口子）", () => {
  it("默认不启用：规整出来不带这个字段，默认规则也没有", () => {
    expect(默认组织规则.公海.按线上限).toBeUndefined();
    expect(规整组织规则(undefined).公海).not.toHaveProperty("按线上限");
    expect(开({}).公海).not.toHaveProperty("按线上限");
  });

  it("没启用：不管给不给业务线、线上有没有设值，取值都等于按人设的值", () => {
    const 规则 = 开({ 按线上限: { 启用: false, 上限: { 内贸: 5, 外贸: 6 } } });
    for (const 线 of [undefined, null, "内贸", "外贸"] as const) {
      expect(持有上限of(规则, "甲", 线)).toBe(持有上限of(开({}), "甲"));
      expect(持有上限of(规则, "乙", 线)).toBe(200);
      expect(持有上限of(规则, "没单设的人", 线)).toBe(30);
    }
    expect(持有上限of(开({}), "甲")).toBe(500);
  });

  it("启用但这条线没设值、或没给业务线：照按人设的值", () => {
    const 规则 = 开({ 按线上限: { 启用: true, 上限: { 外贸: 80 } } });
    expect(持有上限of(规则, "甲", "内贸")).toBe(500);
    expect(持有上限of(规则, "甲")).toBe(500);
    expect(持有上限of(规则, "乙", null)).toBe(200);
  });

  it("启用且设了这条线：取线上的；999 = 不限；持有上限没开仍然不限", () => {
    const 规则 = 开({ 按线上限: { 启用: true, 上限: { 内贸: 120, 外贸: 999 } } });
    expect(持有上限of(规则, "甲", "内贸")).toBe(120);
    expect(持有上限of(规则, "乙", "外贸")).toBeNull();
    expect(持有上限of({ ...规则, 公海: { ...规则.公海, 持有上限开: false } }, "甲", "内贸")).toBeNull();
  });

  it("合上改动：能存能读回；填错报错；不传这一项就原样保留；传了别的项不动它", () => {
    const 现在 = 开({});
    const 改 = 合上改动(现在, { 公海: { 按线上限: { 启用: true, 上限: { 内贸: 90 } } } });
    expect(改).not.toHaveProperty("error");
    const 新 = 改 as typeof 现在;
    expect(规整组织规则(JSON.parse(JSON.stringify(新))).公海.按线上限).toEqual({ 启用: true, 上限: { 内贸: 90 } });
    expect(持有上限of(新, "甲", "内贸")).toBe(90);
    const 再 = 合上改动(新, { 公海: { 默认上限: 40 } }) as typeof 现在;
    expect(再.公海.按线上限).toEqual({ 启用: true, 上限: { 内贸: 90 } });
    expect(合上改动(现在, { 公海: { 按线上限: { 启用: true, 上限: { 内贸: -1 } } } })).toHaveProperty("error");
    expect(合上改动(现在, { 公海: { 按线上限: { 启用: "是" as unknown as boolean, 上限: {} } } })).toHaveProperty("error");
  });
});
