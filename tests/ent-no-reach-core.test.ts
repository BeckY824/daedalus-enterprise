import { describe, expect, it } from "vitest";
import { 再联系时间错, 再联系最晚, 顺延判断, 顺延次数默认 } from "@/lib/enterprise/no-reach-core";
import { 是工作日, 北京日, 下一天 } from "@/lib/enterprise/cn-workday";

// 固定时钟：从一个固定毫秒数往后找连续两个工作日 / 周五，不写日历日期
const 天 = 86_400_000;
const 起 = 1_800_000_000_000;
const 北京中午 = (ms: number) => new Date(Date.parse(`${北京日(new Date(ms))}T12:00:00+08:00`));
const 找 = (条件: (日: string) => boolean): Date => {
  for (let i = 0; i < 400; i++) {
    const t = 北京中午(起 + i * 天);
    if (条件(北京日(t))) return t;
  }
  throw new Error("找不到");
};

describe("没联系上：再联系时间和次数上限", () => {
  const 现在 = 找((日) => 是工作日(日) && !是工作日(下一天(日)));

  it("最晚到下一个工作日结束，跳过休息日", () => {
    const 最晚 = 再联系最晚(现在);
    expect(是工作日(北京日(最晚))).toBe(true);
    for (let 日 = 下一天(北京日(现在)); 日 < 北京日(最晚); 日 = 下一天(日)) expect(是工作日(日)).toBe(false);
    expect(再联系时间错(最晚, 现在)).toBeNull();
    expect(再联系时间错(new Date(最晚.getTime() + 60_000), 现在)).toContain("下一个工作日结束");
  });

  it("过去的时间、没填的时间不收", () => {
    expect(再联系时间错(现在, 现在)).toContain("晚于现在");
    expect(再联系时间错(new Date(NaN), 现在)).toContain("请填");
  });

  it("默认 2 次，第 3 次不顺延并说明", () => {
    expect(顺延判断(1, 顺延次数默认)).toEqual({ 顺延: true });
    expect(顺延判断(2, 顺延次数默认)).toEqual({ 顺延: false, 话: "已经顺延 2 次，这次记了也不再顺延" });
  });
});
