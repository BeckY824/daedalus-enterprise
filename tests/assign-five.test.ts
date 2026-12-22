/**
 * T-0710：分配方式「五种」的落值闸（src/lib/enterprise/assign-five.ts，纯函数）。
 * 口径出处：方案-T-0223 第七节 1、2（落值闸 / 旧值收口）；五种 = 指定分配 / 自动分配 / 公海捞取 / 暂不分配 / 个人自持。
 * 不写日历日期。
 */
import { describe, expect, it } from "vitest";
import { 五种分配方式, 归一分配方式, 核分配方式落值, 是五值 } from "@/lib/enterprise/assign-five";
import { 字典定义, 旧分配方式转五值 } from "@/lib/enterprise/dict-kinds";
import { 系统分配方式 } from "@/lib/project/proj-fields";
import { 客户层分配方式 } from "@/lib/enterprise/market-transfer";

const 范围 = { 可选: [...五种分配方式], 全部: [...五种分配方式], 旧映射: 旧分配方式转五值 };

describe("一处定义：所有引用点都从 五种分配方式 来", () => {
  it("字典默认、系统分配方式、市场转销售的客户层分配方式都落在五种里", () => {
    expect([...字典定义.assign.默认]).toEqual([...五种分配方式]);
    for (const v of Object.values(系统分配方式)) expect(五种分配方式, `系统分配方式 ${v}`).toContain(v);
    expect(五种分配方式).toContain(客户层分配方式);
    expect(五种分配方式).toHaveLength(5);
  });
  it("是五值：五个都认，旧三值 / 乱写 / 空 / 非字符串都不认", () => {
    for (const v of 五种分配方式) expect(是五值(v), v).toBe(true);
    for (const v of ["自持", "非自持", "公海领取", "出公海归您（含他人分配）", "乱写", "", null, undefined, 3]) expect(是五值(v), String(v)).toBe(false);
  });
});

describe("归一分配方式（读到旧值 / 空值时统一归一，只返回值、不写库）", () => {
  const 表: [unknown, string | null][] = [
    [null, null], [undefined, null], ["", null], ["   ", null],
    ["指定分配", "指定分配"], [" 个人自持 ", "个人自持"],
    ["自持", "个人自持"], ["非自持", "指定分配"], ["公海领取", "公海捞取"], ["出公海归您（含他人分配）", "公海捞取"],
    ["乱写", null], [5, null],
  ];
  for (const [入, 期望] of 表) it(`${JSON.stringify(入)} → ${JSON.stringify(期望)}`, () => expect(归一分配方式(入, 旧分配方式转五值), `入=${String(入)} 期望=${String(期望)}`).toBe(期望));
  it("旧值转出来的五值不在可选名单里（比如该项被改名）就不转", () => {
    expect(归一分配方式("自持", 旧分配方式转五值, ["指定分配", "自动分配"])).toBeNull();
  });
});

describe("核分配方式落值：各写入口（编辑 / 行内改 / 批量 / 导入）共用的闸", () => {
  it("没交这一格 → 不动", () => expect(核分配方式落值(undefined, "指定分配", 范围)).toEqual({ 动作: "不动" }));
  it("交空 → 清空（人工清空允许，同原行为）", () => {
    expect(核分配方式落值("", "指定分配", 范围)).toEqual({ 动作: "写", 值: null });
    expect(核分配方式落值(null, null, 范围)).toEqual({ 动作: "写", 值: null });
  });
  it("交的是可选五值之一 → 写", () => expect(核分配方式落值(" 自动分配 ", null, 范围)).toEqual({ 动作: "写", 值: "自动分配" }));
  it("交乱写 / 第六项 → 拒，错误句不变", () => {
    for (const v of ["乱写", "自建一项"]) expect(核分配方式落值(v, "指定分配", 范围), v).toEqual({ 动作: "拒", 错: `分配方式「${v}」不在可选范围内，请刷新后重选` });
  });
  it("库里是旧值、表单原样带回 → 不动（不写库，也不挡住其他格保存）", () => {
    expect(核分配方式落值("自持", "自持", 范围)).toEqual({ 动作: "不动" });
    expect(核分配方式落值("乱写", "乱写", 范围)).toEqual({ 动作: "不动" });
  });
  it("库里是某个五值但已被停用、原样带回 → 放行（写回同值）", () => {
    const 停了 = { ...范围, 可选: 五种分配方式.filter((x) => x !== "暂不分配") };
    expect(核分配方式落值("暂不分配", "暂不分配", 停了)).toEqual({ 动作: "写", 值: "暂不分配" });
    expect(核分配方式落值("暂不分配", "指定分配", 停了)).toMatchObject({ 动作: "拒" });
  });
  it("旧页面（没刷新）交旧三值、且和库里现值不同 → 归一成五值再写（旧值收口）", () => {
    expect(核分配方式落值("自持", "指定分配", 范围)).toEqual({ 动作: "写", 值: "个人自持" });
    expect(核分配方式落值("公海领取", null, 范围)).toEqual({ 动作: "写", 值: "公海捞取" });
  });
});
