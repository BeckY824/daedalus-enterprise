/**
 * 1213A-69：周末、节假日开着接收的人，白天首次跟进照常计时（E-1244 二选 A）。纯函数用例，全部注入固定时刻，周几由锚点日推出，期望值由输入推算，不依赖今天。
 * 钟口径 = reply-overdue.ts 首条* 那一组 + 首条口径 + weekend-clock.ts 他休息日照常。DB 链路见 ent-weekend-clock-db.test.ts。
 */
import { describe, expect, it, afterEach } from "vitest";
import { 首条口径 } from "@/lib/enterprise/reply-overdue";
import { 首条提醒到期, 首条转出到期, 首条该做, 不执行, 首条步后 } from "@/lib/biz-core/overdue-clock"; import { 顺延钟, 不执行钟 } from "@/lib/biz-core/rest-clock";
import { 他休息日照常, 关着的周末钟, type 周末钟 } from "@/lib/enterprise/weekend-clock";
import { 设免打扰, 设公司自定日, 北京日, 是工作日 } from "@/lib/biz-core/cn-workday";

// 锚点：固定注入时刻往前找一个北京周一，要求它起 21 天里「是工作日」都等于周一到周五（没有法定假日、调休）
const 注入时刻 = new Date(947_649_600_000);
const 锚 = (() => {
  const 日 = (d: string, n: number) => 北京日(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));
  let d = 日(北京日(注入时刻), -14);
  for (let i = 0; i < 400; i++, d = 日(d, -1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) continue;
    let 整齐 = true;
    for (let n = 0; n < 21 && 整齐; n++) {
      const x = 日(d, n), 周几 = new Date(`${x}T00:00:00Z`).getUTCDay();
      if (是工作日(x) !== (周几 >= 1 && 周几 <= 5)) 整齐 = false;
    }
    if (整齐) return Date.parse(`${d}T00:00:00Z`) - 8 * 3_600_000;
  }
  throw new Error("找不到符合条件的基准周一");
})();
/** 锚点周一起第 天 天的北京 h:mi（0 = 周一，4 = 周五，5 = 周六，6 = 周日，7 = 下周一） */
const 京 = (天: number, h: number, mi = 0) => new Date(锚 + 天 * 86_400_000 + (h * 60 + mi) * 60_000);
const 周一零点 = 京(0, 0);

const 钟 = (人: Record<string, { 接收?: boolean; 周末假日接收?: boolean }>, 起: Date, 人开于: Record<string, string> = {}): 周末钟 => ({ 开着: true, 起, 接收表: 人, 人开于 });
const 开 = { 接收: true, 周末假日接收: true };

afterEach(() => {
  设免打扰(undefined);
  设公司自定日([]);
});

describe("休息日照常：计时函数（按人）", () => {
  it("锚点周一起：周六 = 5、周日 = 6，休息日整天不执行；休息日照常的人只有夜里不执行", () => {
    expect(new Date(周一零点.getTime() + 8 * 3_600_000).getUTCDay()).toBe(1);
    expect(不执行(京(5, 12))).toBe(true);
    expect(不执行钟(京(5, 12), false)).toBe(true);
    expect(不执行钟(京(5, 12), true)).toBe(false);
    expect(不执行钟(京(5, 8, 29), true)).toBe(true);
    expect(不执行钟(京(5, 8, 30), true)).toBe(false);
    expect(不执行钟(京(5, 21, 59), true)).toBe(false);
    expect(不执行钟(京(5, 22), true)).toBe(true);
  });

  it("没开的人和以前一模一样（首条* 默认参数）：周六 10:00 分来 → 下周一 09:00 提醒、09:30 再提醒、10:00 收回", () => {
    expect(首条提醒到期(京(5, 10))).toEqual(京(7, 9, 0));
    expect(首条提醒到期(京(5, 10), false)).toEqual(京(7, 9, 0));
    expect(首条转出到期({ overdueAt: 京(7, 9, 0) })).toEqual(京(7, 10, 0));
  });

  it("开着的人：周六 10:00 分来 → 10:30 提醒、11:00 再提醒、11:30 收回（30 / 60 / 90 分钟，周末白天照常）", () => {
    const 起 = 京(5, 10);
    expect(首条提醒到期(起, true)).toEqual(京(5, 10, 30));
    expect(首条该做({ since: 起, overdueAt: null }, 京(5, 10, 29), true)).toBeNull();
    expect(首条该做({ since: 起, overdueAt: null }, 京(5, 10, 30), true)).toBe("提醒");
    expect(首条该做({ since: 起, overdueAt: 京(5, 10, 30) }, 京(5, 10, 59), true)).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 京(5, 10, 30) }, 京(5, 11), true)).toBe("再提醒");
    expect(首条该做({ since: 起, overdueAt: 京(5, 10, 30), overdue2At: 京(5, 11) }, 京(5, 11, 29), true)).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 京(5, 10, 30), overdue2At: 京(5, 11) }, 京(5, 11, 30), true)).toBe("转");
    expect(首条转出到期({ overdueAt: 京(5, 10, 30) }, true)).toEqual(京(5, 11, 30));
    // 同一时刻没开的人：什么都不做
    expect(首条该做({ since: 起, overdueAt: null }, 京(5, 10, 30), false)).toBeNull();
  });

  it("跨 22:00：周六 21:50 分来 → 周六 22:20 在夜里，顺延到周日 08:30 提醒、09:00 再提醒、09:30 收回；没开的人顺延到周一", () => {
    expect(首条提醒到期(京(5, 21, 50), true)).toEqual(京(6, 8, 30));
    expect(首条转出到期({ overdueAt: 京(6, 8, 30) }, true)).toEqual(京(6, 9, 30));
    expect(首条提醒到期(京(5, 21, 50), false)).toEqual(京(7, 9, 0));
    // 提醒 21:10、再提醒 21:40，收回落夜里 → 次日 08:30 先晨提醒、09:00 收回
    expect(首条转出到期({ overdueAt: 京(5, 21, 10), overdue2At: 京(5, 21, 40) }, true)).toEqual(京(6, 9, 0));
    expect(首条该做({ since: 京(5, 20, 40), overdueAt: 京(5, 21, 10), overdue2At: 京(5, 21, 40) }, 京(6, 8, 30), true)).toBe("晨提醒");
  });

  it("跨周五夜到周六：周五 21:50 分来，开着的人周六 08:30 提醒、09:00 再提醒、09:30 收回；没开的人下周一 08:30 / 09:00 / 09:30", () => {
    expect(首条提醒到期(京(4, 21, 50), true)).toEqual(京(5, 8, 30));
    expect(首条步后(京(5, 8, 30), true)).toEqual(京(5, 9, 0));
    expect(首条转出到期({ overdueAt: 京(5, 8, 30) }, true)).toEqual(京(5, 9, 30));
    expect(首条提醒到期(京(4, 21, 50), false)).toEqual(京(7, 8, 30));
    // 周日夜里 23:00 分来：开着的人周一（工作日）08:30 起算，两种人一样
    expect(首条提醒到期(京(6, 23), true)).toEqual(京(7, 9, 0));
    expect(首条提醒到期(京(6, 23), false)).toEqual(京(7, 9, 0));
  });

  it("夜里（凌晨）分来：周六 03:00 分来，开着的人周六 08:30 起算 → 09:00 提醒；没开的人周一", () => {
    expect(首条提醒到期(京(5, 3), true)).toEqual(京(5, 9, 0));
    expect(首条提醒到期(京(5, 3), false)).toEqual(京(7, 9, 0));
    expect(顺延钟(京(5, 3), true)).toEqual(京(5, 8, 30));
    expect(顺延钟(京(5, 3), false)).toEqual(京(7, 8, 30));
  });

  it("免打扰开关关着：工作日夜里照常计时（全天 24 小时）；休息日白天范围仍是 08:30–22:00（不变成全天），没开的人休息日仍整天不计", () => {
    设免打扰(undefined, false);
    // 工作日（周二）夜里：和以前一样 24 小时
    expect(首条提醒到期(京(1, 23), true)).toEqual(京(1, 23, 30));
    expect(首条提醒到期(京(1, 23), false)).toEqual(京(1, 23, 30));
    // 休息日（周六）：白天照常，22:00 之后和 08:30 之前仍不计，顺延到第二天 08:30
    expect(不执行钟(京(5, 12), true)).toBe(false);
    expect(不执行钟(京(5, 8, 29), true)).toBe(true);
    expect(不执行钟(京(5, 22), true)).toBe(true);
    expect(首条提醒到期(京(5, 23), true)).toEqual(京(6, 9, 0));
    expect(首条提醒到期(京(5, 3), true)).toEqual(京(5, 9, 0));
    expect(首条提醒到期(京(5, 23), false)).toEqual(京(7, 9, 0));
    // 周五 23:50 + 30 分钟跨到周六凌晨：休息日夜里，顺延到周六 08:30
    expect(首条步后(京(4, 23, 50), true)).toEqual(京(5, 8, 30));
  });

  it("免打扰改了时段（23:00–07:00）：开着的人休息日白天范围跟着改；开关关着时同样跟着改", () => {
    设免打扰({ 起: 23, 止: 7 });
    expect(不执行钟(京(5, 7, 59), true)).toBe(false);
    expect(不执行钟(京(5, 6, 59), true)).toBe(true);
    expect(不执行钟(京(5, 22, 30), true)).toBe(false);
    expect(不执行钟(京(5, 23), true)).toBe(true);
    设免打扰({ 起: 23, 止: 7 }, false);
    expect(不执行钟(京(5, 22, 30), true)).toBe(false);
    expect(不执行钟(京(5, 23, 30), true)).toBe(true);
    expect(不执行钟(京(5, 6, 59), true)).toBe(true);
    expect(不执行钟(京(5, 7), true)).toBe(false);
    expect(不执行钟(京(1, 23, 30), true)).toBe(false); // 工作日、开关关着：全天计时
  });

  it("调休上班的周六（公司自定补班）：对谁都是工作日，和开关无关，照常计时", () => {
    设公司自定日([{ 日: 北京日(京(5, 12)), 类型: "补班", 说明: "" }]);
    expect(首条提醒到期(京(5, 10), false)).toEqual(京(5, 10, 30));
    expect(首条提醒到期(京(5, 10), true)).toEqual(京(5, 10, 30));
  });

  it("法定放假日（公司自定放假的工作日，不写日历日期）：开着的人照常，没开的人顺延到假期后第一个工作日", () => {
    设公司自定日([{ 日: 北京日(京(1, 12)), 类型: "放假", 说明: "" }, { 日: 北京日(京(2, 12)), 类型: "放假", 说明: "" }]);
    expect(首条提醒到期(京(1, 10), true)).toEqual(京(1, 10, 30));
    expect(首条提醒到期(京(1, 10), false)).toEqual(京(3, 9, 0));
    expect(首条转出到期({ overdueAt: 京(1, 10, 30) }, true)).toEqual(京(1, 11, 30));
    expect(首条转出到期({ overdueAt: 京(1, 10, 30) }, false)).toEqual(京(3, 9, 0));
  });
});

describe("休息日照常：谁照常、起点从哪一刻起算（首条口径）", () => {
  const 上线 = 京(5, 9); // 总开关打开的那一刻 = 周六 09:00

  it("总开关关着 / 没传钟：谁都不照常，起点原样", () => {
    expect(首条口径(null, "甲", { since: 京(5, 8), overdueAt: null })).toEqual({ since: 京(5, 8), 休息日照常: false });
    expect(首条口径(关着的周末钟(上线), "甲", { since: 京(5, 8), overdueAt: null })).toEqual({ since: 京(5, 8), 休息日照常: false });
    expect(他休息日照常(关着的周末钟(上线), "甲")).toBeNull();
  });

  it("他关了周末假日接收、或关了接收：不照常（整天照旧不计）；没存过的人按默认（开）照常", () => {
    const k = 钟({ 乙: { 接收: true, 周末假日接收: false }, 丙: { 接收: false, 周末假日接收: true }, 甲: 开 }, 上线);
    expect(首条口径(k, "乙", { since: 京(5, 10), overdueAt: null }).休息日照常).toBe(false);
    expect(首条口径(k, "丙", { since: 京(5, 10), overdueAt: null }).休息日照常).toBe(false);
    expect(首条口径(k, "甲", { since: 京(5, 10), overdueAt: null }).休息日照常).toBe(true);
    expect(首条口径(k, "没存过", { since: 京(5, 10), overdueAt: null }).休息日照常).toBe(true);
  });

  it("上线时周末里已在途的线索从上线那一刻起算（不一上线就收回积压的）：周六 08:00 分来、09:00 上线 → 09:00 起算，09:30 才提醒", () => {
    const k = 钟({}, 上线);
    const 口 = 首条口径(k, "甲", { since: 京(5, 8), overdueAt: null });
    expect(口).toEqual({ since: 上线, 休息日照常: true });
    expect(首条提醒到期(口.since, 口.休息日照常)).toEqual(京(5, 9, 30));
    // 上线那一刻扫：什么都不做；09:30 才提醒
    expect(首条该做({ since: 口.since, overdueAt: null }, 上线, true)).toBeNull();
    expect(首条该做({ since: 口.since, overdueAt: null }, 京(5, 9, 30), true)).toBe("提醒");
    // 周五夜里 21:50 分来、周六 09:00 上线（旧口径要等到下周一 08:30）：同样从上线起算
    expect(首条口径(k, "甲", { since: 京(4, 21, 50), overdueAt: null }).since).toEqual(上线);
    // 起点在上线以后的不动
    expect(首条口径(k, "甲", { since: 京(5, 9, 10), overdueAt: null })).toEqual({ since: 京(5, 9, 10), 休息日照常: true });
  });

  it("上线时已在途、旧口径本来早就该提醒的（工作日分来）：起点不动；已经发过提醒的链，剩下的步照旧按休息日不计走（上线那一刻不会有一起收回）", () => {
    const k = 钟({}, 上线);
    // 周五 15:00 分来、15:30 提醒、16:00 再提醒，之后没人理；周六 09:00 上线：照旧顺延到下周一，不在周六收回
    const s = { since: 京(4, 15), overdueAt: 京(4, 15, 30), overdue2At: 京(4, 16) };
    expect(首条口径(k, "甲", s)).toEqual({ since: 京(4, 15), 休息日照常: false });
    expect(首条该做(s, 京(5, 10), false)).toBeNull();
    expect(首条该做(s, 京(7, 8, 30), false)).toBe("转");
    // 上线以后才发的提醒，他开着 → 之后的步照常
    expect(首条口径(k, "甲", { since: 京(5, 9, 10), overdueAt: 京(5, 9, 40) }).休息日照常).toBe(true);
    // 没发过提醒、旧口径本来就该提醒的（周四分来没扫到）：起点不动，且按旧口径（休息日不计）算，不因打开而提前
    expect(首条口径(k, "甲", { since: 京(3, 10), overdueAt: null })).toEqual({ since: 京(3, 10), 休息日照常: false });
  });

  it("工作日里打开：没提醒过的不被推迟（旧到期还没到新到期的，起点不动）；旧到期不早于新到期的（周末分来等周一）才改从下限起算", () => {
    // 周五 10:00 打开；09:45 分来、本来 10:15 提醒：起点不动，10:15 照提醒（不被推到 10:30）
    const k = 钟({}, 京(4, 10));
    const 口 = 首条口径(k, "甲", { since: 京(4, 9, 45), overdueAt: null });
    expect(口).toEqual({ since: 京(4, 9, 45), 休息日照常: true });
    expect(首条提醒到期(口.since, 口.休息日照常)).toEqual(京(4, 10, 15));
    // 09:30 分来、本来 10:00 提醒：同样不动
    expect(首条口径(k, "甲", { since: 京(4, 9, 30), overdueAt: null }).since).toEqual(京(4, 9, 30));
    // 周五 09:40 分来（旧到期 10:10）、10:00 打开 → 新到期 10:30，旧到期更早，不动
    expect(首条口径(k, "甲", { since: 京(4, 9, 40), overdueAt: null }).since).toEqual(京(4, 9, 40));
    // 周五 21:50 分来（旧口径下周一 09:00 才提醒）、周六 09:00 打开 → 新到期 09:30 更早，改从下限起算
    expect(首条口径(钟({}, 京(5, 9)), "甲", { since: 京(4, 21, 50), overdueAt: null }).since).toEqual(京(5, 9));
  });

  it("中途开关从关到开：下限 = 他翻开的那一刻（不回头补）；开着时已发的提醒到下限以后才算", () => {
    const 翻开 = 京(5, 15);
    const k = 钟({ 甲: 开 }, 上线, { 甲: 翻开.toISOString() });
    // 周六 10:00 分来（他那时关着）、15:00 翻开：从 15:00 起算，15:30 才提醒
    const 口 = 首条口径(k, "甲", { since: 京(5, 10), overdueAt: null });
    expect(口).toEqual({ since: 翻开, 休息日照常: true });
    expect(首条提醒到期(口.since, true)).toEqual(京(5, 15, 30));
    // 翻开以前已发过的提醒：剩下的步按旧口径
    expect(首条口径(k, "甲", { since: 京(5, 10), overdueAt: 京(5, 10, 30) }).休息日照常).toBe(false);
    // 他的下限比总开关上线更早 → 取上线（取晚）
    expect(他休息日照常(钟({ 甲: 开 }, 上线, { 甲: 京(4, 9).toISOString() }), "甲")?.下限).toEqual(上线);
    // 值坏了当没有
    expect(他休息日照常(钟({ 甲: 开 }, 上线, { 甲: "不是时刻" }), "甲")?.下限).toEqual(上线);
  });

  it("中途开关从开到关：下一遍现算，他剩下的步（周末）不再计，回到整天不计", () => {
    const 开着 = 钟({ 甲: 开 }, 上线);
    const 关了 = 钟({ 甲: { 接收: true, 周末假日接收: false } }, 上线);
    const s = { since: 京(5, 10), overdueAt: 京(5, 10, 30) };
    expect(首条口径(开着, "甲", s).休息日照常).toBe(true);
    expect(首条口径(关了, "甲", s).休息日照常).toBe(false);
    expect(首条该做(s, 京(5, 11), 首条口径(开着, "甲", s).休息日照常)).toBe("再提醒");
    expect(首条该做(s, 京(5, 11), 首条口径(关了, "甲", s).休息日照常)).toBeNull();
  });

  it("接手的人按他自己的开关：同一条链、持有人换成没开的那位，口径跟着变", () => {
    const k = 钟({ 甲: 开, 乙: { 接收: true, 周末假日接收: false } }, 上线);
    const 接手 = { since: 京(5, 11), overdueAt: null };
    expect(首条口径(k, "甲", 接手).休息日照常).toBe(true);
    expect(首条口径(k, "乙", 接手).休息日照常).toBe(false);
    expect(首条该做(接手, 京(5, 11, 30), 首条口径(k, "甲", 接手).休息日照常)).toBe("提醒");
    expect(首条该做(接手, 京(5, 11, 30), 首条口径(k, "乙", 接手).休息日照常)).toBeNull();
  });

  it("工作日里两种人一模一样（开关只管休息日）", () => {
    const k = 钟({ 乙: { 接收: true, 周末假日接收: false } }, 上线);
    for (const 人 of ["甲", "乙"]) {
      const 口 = 首条口径(k, 人, { since: 京(7, 10), overdueAt: null });
      expect(首条提醒到期(口.since, 口.休息日照常)).toEqual(京(7, 10, 30));
    }
  });
});

describe("首条口径「起点不动」那支：休息日照常 = 首条提醒到期(起点, true) ≥ 下限（打开不提前）", () => {
  it("周六 12:00 分来、周一 08:55 打开：09:00 才提醒，08:55 不提醒；收回也不提前", () => {
    const 打开 = 京(7, 8, 55);
    const k = 钟({}, 打开);
    const s = { since: 京(5, 12), overdueAt: null as Date | null };
    const 口 = 首条口径(k, "甲", s);
    expect(口).toEqual({ since: s.since, 休息日照常: false });
    expect(首条提醒到期(口.since, 口.休息日照常)).toEqual(京(7, 9));
    expect(首条该做(s, 打开, 口.休息日照常)).toBeNull();
    expect(首条该做(s, 京(7, 9), 口.休息日照常)).toBe("提醒");
    // 收回：旧口径 09:00 提醒、09:30 再提醒、10:00 收回，打开后不变
    expect(首条转出到期({ overdueAt: 京(7, 9) }, 口.休息日照常)).toEqual(京(7, 10));
    // 收回积压：09:00 前已发过提醒的链（提醒在下限之前）照旧，不在打开那一刻收回
    const 发过 = { since: 京(4, 15), overdueAt: 京(4, 15, 30), overdue2At: 京(4, 16) };
    const 口2 = 首条口径(k, "甲", 发过);
    expect(口2.休息日照常).toBe(false);
    // 步子和没有这个功能时一模一样（周五 16:30 本该转的，周末没人扫，周一第一遍转；不多不少）
    expect(首条该做(发过, 打开, 口2.休息日照常)).toBe(首条该做(发过, 打开, false));
    expect(首条转出到期(发过, 口2.休息日照常)).toEqual(首条转出到期(发过, false));
  });

  it("免打扰关着、周日夜里打开、周五 23:30 分来：不在周一 00:00 提醒（旧口径本来也不会）", () => {
    设免打扰({ 起: 22, 止: 8.5 }, false);
    const 打开 = 京(6, 23, 30);
    const 口 = 首条口径(钟({}, 打开), "甲", { since: 京(4, 23, 30), overdueAt: null });
    const 到期 = 首条提醒到期(口.since, 口.休息日照常);
    expect(到期.getTime()).toBeGreaterThanOrEqual(打开.getTime());
    expect(到期.getTime()).toBeGreaterThan(京(7, 0).getTime());
    expect(到期.getTime()).toBeLessThanOrEqual(首条提醒到期(京(4, 23, 30), false).getTime());
    expect(首条该做({ since: 口.since, overdueAt: null }, 京(7, 0), 口.休息日照常)).toBeNull();
  });

  it("穷举（打开时刻 × 分来时刻，各 15 分钟一格跑一周，免打扰开 / 关各一遍）：从不早于打开时刻提醒（旧口径本来就早该到期的除外），也不比旧口径晚", () => {
    const 格 = 15 * 60_000, 格数 = (7 * 24 * 60) / 15;
    for (const 开关 of [true, false]) {
      设免打扰({ 起: 22, 止: 8.5 }, 开关);
      for (let a = 0; a < 格数; a++) {
        const 打开 = new Date(周一零点.getTime() + a * 格);
        const k = 钟({}, 打开);
        for (let b = 0; b < 格数; b++) {
          const 起 = new Date(周一零点.getTime() + b * 格);
          const 口 = 首条口径(k, "甲", { since: 起, overdueAt: null });
          const 到期 = 首条提醒到期(口.since, 口.休息日照常).getTime();
          const 旧 = 首条提醒到期(起, false).getTime();
          if (到期 < 打开.getTime()) {
            // 打开前就到期 = 只有旧口径本来就已到期的（照旧，不因打开提前，也不新增）
            if (到期 !== 旧 || 口.休息日照常) throw new Error(`早于打开：开关${开关} 打开=${a} 分来=${b}`);
          }
          if (到期 > 旧) throw new Error(`比旧口径晚：开关${开关} 打开=${a} 分来=${b}`);
          // 没提醒过且起点没动、开着休息日照常的：到期必须不早于打开
          if (口.休息日照常 && 到期 < 打开.getTime()) throw new Error(`照常却早于打开：开关${开关} 打开=${a} 分来=${b}`);
        }
      }
    }
  }, 120_000);
});
