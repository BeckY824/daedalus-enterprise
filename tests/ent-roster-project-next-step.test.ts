import { describe, it, expect } from "vitest";
import { 名单下一步 } from "@/lib/project-core/roster-next";
import { 进行中有下一步, 下一步有效时刻 } from "@/lib/project-core/next-step-time";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

const 基准 = 1_700_000_000_000;
const 天 = 86_400_000;

describe("F-085 客户名单下一步：客户计划与项目下一步取最早", () => {
  it("客户没计划、项目有下一步：名单有值（本周要跟不再空）", () => {
    const v = 名单下一步(null, [new Date(基准 + 天)]);
    expect(v).not.toBeNull();
    expect(new Date(v!).getTime()).toBeGreaterThan(基准);
  });
  it("都没有：null", () => {
    expect(名单下一步(null, [])).toBeNull();
    expect(名单下一步(null, [null])).toBeNull();
  });
  it("只有客户计划：原样返回", () => {
    const p = new Date(基准 + 3 * 天).toISOString();
    expect(名单下一步(p, [])).toBe(p);
  });
  it("两边都有：取更早的", () => {
    const 计划 = new Date(基准 + 5 * 天).toISOString();
    const 项目 = new Date(基准 + 2 * 天);
    expect(名单下一步(计划, [项目])).toBe(项目.toISOString());
    const 早计划 = new Date(基准 + 1 * 天).toISOString();
    expect(名单下一步(早计划, [项目])).toBe(早计划);
  });
  it("多个项目取最早", () => {
    const a = new Date(基准 + 4 * 天), b = new Date(基准 + 2 * 天);
    expect(名单下一步(null, [a, b])).toBe(b.toISOString());
  });
  it("老数据北京 00:00 的项目下一步：名单取当天 08:30", () => {
    const 零点 = 北京墙钟转时刻(`${时刻转北京墙钟(new Date(基准 + 天))!.slice(0, 10)} 00:00`)!;
    const v = 名单下一步(null, [零点]);
    expect(v).toBe(下一步有效时刻(零点)!.toISOString());
    expect(时刻转北京墙钟(new Date(v!))!.endsWith(" 08:30")).toBe(true);
  });
  it("只有日期的计划与同一天项目时刻比较：取更早的一个", () => {
    const 日 = 时刻转北京墙钟(new Date(基准))!.slice(0, 10);
    const 晚项目 = 北京墙钟转时刻(`${日} 15:00`)!;
    // 日期型计划按 UTC 0 点解析 = 北京 08:00，早于当天 15:00 的项目
    expect(名单下一步(日, [晚项目])).toBe(日);
    const 早项目 = 北京墙钟转时刻(`${日} 07:00`)!;
    expect(名单下一步(日, [早项目])).toBe(早项目.toISOString());
  });
  it("「进行中有下一步」条件：没结局、不在公海、有下一步（已结束 / 公海不算）", () => {
    expect(进行中有下一步.result).toBeNull();
    expect(进行中有下一步.pooledAt).toBeNull();
    expect(进行中有下一步.nextStepAt).toEqual({ not: null });
  });
});
