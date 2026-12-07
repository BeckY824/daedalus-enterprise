/**
 * E-978 第 4 条（E-965 方案 1A 2A 3A 4A 5B，同日更正：免打扰默认 22:00–08:00，顺延落点次日 08:00，08:00 先提醒、08:30 再收回）。
 * 纯函数用例，注入固定时刻，期望值由输入推算；周几由锚点日推出，不依赖今天。
 */
import { describe, expect, it, afterEach } from "vitest";
import { 首条提醒到期, 首条转出到期, 首条该做, 超时提醒到期, 超时转出安排, 超时转出到期, 该做, 在夜里, 不执行, 被指定者照常 } from "@/lib/enterprise/reply-overdue";
import { 设免打扰, 读免打扰, 北京日, 是工作日 } from "@/lib/enterprise/cn-workday";

// 锚点：从今天往前找一个北京周一，要求它起 14 天里「是工作日」都等于周一到周五（没有法定假日、调休），这样周几、周末按周一到周五推；不写死日历日期
const 锚 = (() => {
  const 日 = (d: string, n: number) => 北京日(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));
  let d = 日(北京日(new Date()), -14);
  for (let i = 0; i < 400; i++, d = 日(d, -1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) continue;
    let 整齐 = true;
    for (let n = 0; n < 14 && 整齐; n++) {
      const x = 日(d, n), 周几 = new Date(`${x}T00:00:00Z`).getUTCDay();
      if (是工作日(x) !== (周几 >= 1 && 周几 <= 5)) 整齐 = false;
    }
    if (整齐) return Date.parse(`${d}T00:00:00Z`) - 8 * 3_600_000;
  }
  throw new Error("找不到符合条件的基准周一");
})();
const 京 = (天: number, h: number, mi = 0) => new Date(锚 + 天 * 86_400_000 + (h * 60 + mi) * 60_000);

afterEach(() => 设免打扰(undefined));

describe("E-978 免打扰", () => {
  it("锚点是周一，周一到周五都执行（日间）", () => {
    expect(new Date(锚 + 8 * 3_600_000).getUTCDay()).toBe(1);
    for (let d = 0; d < 5; d++) expect(不执行(京(d, 12))).toBe(false);
  });

  it("默认开、22:00–08:00；时段可设；起止相同当没设", () => {
    expect(读免打扰()).toEqual({ 开着: true, 起: 22, 止: 8 });
    设免打扰({ 起: 23, 止: 7 });
    expect(在夜里(京(0, 22, 30))).toBe(false);
    expect(在夜里(京(0, 23))).toBe(true);
    expect(在夜里(京(1, 6, 59))).toBe(true);
    expect(在夜里(京(1, 7))).toBe(false);
    设免打扰({ 起: 5, 止: 5 });
    expect(读免打扰()).toMatchObject({ 起: 22, 止: 8 });
  });

  it("5B：20:40 分到 → 21:10 提醒、21:40 再提醒、收回落夜里 → 次日 08:00 先提醒一次、08:30 才收回", () => {
    const 一 = 京(0, 21, 10), 二 = 京(0, 21, 40);
    expect(首条提醒到期(京(0, 20, 40))).toEqual(一);
    expect(首条转出到期({ overdueAt: 一 })).toEqual(京(1, 8, 30));
    expect(首条该做({ since: 京(0, 20, 40), overdueAt: 一, overdue2At: 二 }, 京(1, 7, 59))).toBeNull();
    expect(首条该做({ since: 京(0, 20, 40), overdueAt: 一, overdue2At: 二 }, 京(1, 8, 0))).toBe("晨提醒");
    // 晨提醒发出后 overdue2At 记成发出时刻 → 08:30 才转
    const 晨 = 京(1, 8, 0);
    expect(首条该做({ since: 京(0, 20, 40), overdueAt: 一, overdue2At: 晨 }, 京(1, 8, 29))).toBeNull();
    expect(首条该做({ since: 京(0, 20, 40), overdueAt: 一, overdue2At: 晨 }, 京(1, 8, 30))).toBe("转");
    expect(首条转出到期({ overdueAt: 一, overdue2At: 二 })).toEqual(京(1, 8, 30));
  });

  it("21:50 分到：收回不在夜里，08:00 提醒、08:30 再提醒、09:00 收回（不变）", () => {
    expect(首条提醒到期(京(0, 21, 50))).toEqual(京(1, 8, 0));
    expect(首条转出到期({ overdueAt: 京(1, 8, 0) })).toEqual(京(1, 9, 0));
  });

  it("23:00 分到：08:00 起算，08:30 提醒、09:00 再提醒、09:30 收回（不变）", () => {
    expect(首条提醒到期(京(0, 23))).toEqual(京(1, 8, 30));
    expect(首条转出到期({ overdueAt: 京(1, 8, 30) })).toEqual(京(1, 9, 30));
  });

  it("周五夜里分到 → 周一 08:00 起算；周五夜里该收回的 → 周一 08:00 先提醒、08:30 收回", () => {
    expect(首条提醒到期(京(4, 21, 50))).toEqual(京(7, 8, 0));
    expect(首条转出到期({ overdueAt: 京(4, 21, 0), overdue2At: 京(4, 21, 40) })).toEqual(京(7, 8, 30));
  });

  it("5B（约了回复时间那条链）：21:45 已提醒、收回落夜里 → 次日 08:00 再提醒一次、08:30 收回（原来 09:00 / 09:30）", () => {
    expect(超时转出安排(京(0, 21, 45))).toEqual({ 种: "再提醒", 时: 京(1, 8, 0), 重计于: 京(1, 8, 0) });
    expect(超时转出到期(京(0, 21, 45))).toEqual(京(1, 8, 30));
    expect(该做({ since: 京(0, 20, 45), overdueAt: 京(0, 21, 45) }, 京(1, 8, 0))).toBe("再提醒");
    expect(该做({ since: 京(0, 20, 45), overdueAt: 京(1, 8, 0) }, 京(1, 8, 30))).toBe("转");
  });

  it("4A：指定 22:30（落在免打扰里）被指定的那一位夜里照常：23:30 提醒、00:00 收回；接手人按免打扰从 08:00 起算 → 09:00 提醒、09:30 收回", () => {
    expect(超时提醒到期(京(0, 22, 30), true)).toEqual(京(0, 23, 30));
    expect(超时转出安排(京(0, 23, 30), true)).toEqual({ 种: "转", 时: 京(1, 0, 0) });
    expect(该做({ since: 京(0, 22, 30), overdueAt: null }, 京(0, 23, 30), true)).toBe("提醒");
    expect(该做({ since: 京(0, 22, 30), overdueAt: null }, 京(0, 23, 30))).toBeNull(); // 不是被指定的那位：夜里什么都不做
    expect(超时提醒到期(京(1, 0, 0))).toEqual(京(1, 9, 0));
    expect(超时转出到期(京(1, 9, 0))).toEqual(京(1, 9, 30));
  });

  it("审后 2：被指定者照常只管基准落在夜里的：指定 22:30 照常；指定 21:00 / 白天不照常；按分配的、接手人（起点 ≠ 基准）不照常", () => {
    expect(被指定者照常({ 按分配: false }, 京(0, 22, 30), 京(0, 22, 30))).toBe(true);
    expect(被指定者照常({ 按分配: false }, 京(1, 2, 0), 京(1, 2, 0))).toBe(true);
    expect(被指定者照常({ 按分配: false }, 京(0, 21, 0), 京(0, 21, 0))).toBe(false);
    expect(被指定者照常({ 按分配: false }, 京(0, 10, 0), 京(0, 10, 0))).toBe(false);
    expect(被指定者照常({ 按分配: true }, 京(0, 22, 30), 京(0, 22, 30))).toBe(false);
    expect(被指定者照常({ 按分配: false }, 京(1, 8, 0), 京(0, 22, 30))).toBe(false);
  });

  it("指定次日 09:30：不冲突，09:00 前提醒之外照常 10:30 超时提醒、11:00 收回", () => {
    expect(超时提醒到期(京(1, 9, 30))).toEqual(京(1, 10, 30));
    expect(超时转出到期(京(1, 10, 30))).toEqual(京(1, 11, 0));
  });

  it("1A：开关关 = 夜里也照常计时（全天 24 小时）；2A：周末仍整天不计时、不归开关管", () => {
    设免打扰(undefined, false);
    expect(在夜里(京(0, 23))).toBe(false);
    expect(首条提醒到期(京(0, 21, 50))).toEqual(京(0, 22, 20));
    expect(首条转出到期({ overdueAt: 京(0, 21, 10), overdue2At: 京(0, 21, 40) })).toEqual(京(0, 22, 10));
    expect(首条该做({ since: 京(0, 21, 50), overdueAt: null }, 京(0, 22, 20))).toBe("提醒");
    expect(不执行(京(5, 12))).toBe(true); // 周六
    expect(不执行(京(6, 23))).toBe(true); // 周日
    expect(首条提醒到期(京(5, 10))).toEqual(京(7, 8, 30)); // 周六上午分来 → 周一 08:00 起算
  });
});
