/**
 * 团队版按时长开通的算法（lib/team-pricing.ts，2026-10-15）。
 *   - 到期日：按日历加月（1-31 加一个月是 2 月底）、落在北京时间那天结束；没到期顺延，过期 / 从没开通 / 原来不限期从今天算
 *   - 应收按分四舍五入（29.9 × 3 = 89.7，不是 89.69999…）
 */
import { describe, it, expect } from "vitest";
import { 加月, 新到期日, 剩几天, 应收, 北京日期, 解析日期, 当天结束, 同步闸 } from "@/lib/team-pricing";

const 天 = 86_400_000;

describe("到期日的算法（不碰库）", () => {
  it("按日历加月：1-31 加一个月是 2 月底，闰年 2-29；跨年不乱", () => {
    expect(北京日期(加月(new Date("2027-01-31T10:00:00+08:00"), 1))).toBe("2027-02-28");
    expect(北京日期(加月(new Date("2028-01-31T10:00:00+08:00"), 1))).toBe("2028-02-29");
    expect(北京日期(加月(new Date("2026-11-15T10:00:00+08:00"), 3))).toBe("2027-02-15");
    expect(北京日期(加月(new Date("2026-10-15T10:00:00+08:00"), 12))).toBe("2027-10-15");
    // 北京时间凌晨（UTC 还是前一天）按北京的日子算
    expect(北京日期(加月(new Date("2026-10-31T01:00:00+08:00"), 1))).toBe("2026-11-30");
  });

  it("新到期日：没到期从原到期日顺延；过期、从没开通、不限期从今天算；都落在北京时间那天结束", () => {
    const now = new Date("2026-10-15T09:00:00Z"); // 北京 17:00
    const 一月后 = 新到期日(null, { months: 1 }, now);
    expect(北京日期(一月后)).toBe("2026-11-15");
    expect(一月后.toISOString()).toBe("2026-11-15T15:59:59.999Z"); // 北京 23:59:59.999
    // 还没到期：在原到期日上加，不吃掉已付的天数
    expect(北京日期(新到期日(当天结束(new Date("2026-11-01T12:00:00+08:00")), { months: 3 }, now))).toBe("2027-02-01");
    // 已经过期：从今天算
    expect(北京日期(新到期日(new Date("2026-10-01T12:00:00+08:00"), { months: 1 }, now))).toBe("2026-11-15");
    // 试用按天
    expect(北京日期(新到期日(null, { days: 14 }, now))).toBe("2026-10-29");
  });

  it("剩几天按北京日期：今天到期 0、明天 1、昨天 -1", () => {
    const now = new Date("2026-10-15T23:30:00+08:00");
    expect(剩几天(当天结束(now), now)).toBe(0);
    expect(剩几天(当天结束(new Date(now.getTime() + 天)), now)).toBe(1);
    expect(剩几天(当天结束(new Date(now.getTime() - 天)), now)).toBe(-1);
  });

  it("应收按分四舍五入；解析日期认 YYYY-MM-DD、不认 2 月 30", () => {
    expect(应收(29.9, 3)).toBe(89.7);
    expect(应收(84.9, 7)).toBe(594.3);
    expect(应收(159, 2)).toBe(318);
    expect(北京日期(解析日期("2026-12-31")!)).toBe("2026-12-31");
    expect(解析日期("2026-02-30")).toBeNull();
    expect(解析日期("12/31/2026")).toBeNull();
  });

  it("同步闸：没开通、到期各一句；没有到期日 = 不限期", () => {
    const now = new Date("2026-10-15T12:00:00Z");
    expect(同步闸({ active: false }, null, now)).toBe("团队同步还没开通");
    expect(同步闸({ active: true }, null, now)).toBeNull();
    expect(同步闸({ active: true }, { paidUntil: null }, now)).toBeNull();
    expect(同步闸({ active: true }, { paidUntil: new Date(now.getTime() + 1000) }, now)).toBeNull();
    expect(同步闸({ active: true }, { paidUntil: new Date("2026-10-14T15:59:59.999Z") }, now)).toMatch(/^团队同步已到期（2026-10-14）.*续费后自动恢复/);
  });
});
