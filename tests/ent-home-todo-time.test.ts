/**
 * 首页顶部待办的时间（设计语言 H-A，11-21，H-新13）：服务端多传的 ISO 瞬间走 smartTime，不从「MM-DD HH:mm」短串认回（短串没年份，跨年会认错）。
 * 单测时区是 Asia/Shanghai（vitest.config），和生产一致；浏览器按企业版业务钟（北京）算那半在 ent-design-ha-layout.ui.test.ts（页面开在伦敦时区）
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { 时段smart, 到期字, 剩余话 } from "@/app/(app)/dashboard/todo-time";
import ReplyDueTodo from "@/app/(app)/dashboard/ReplyDueTodo";
import AwaitAssignTodo from "@/app/(app)/leads/AwaitAssignTodo";
import { 短时刻, 指定回复文字 } from "@/lib/project-core/time-fields";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`).toISOString();
const 现在是 = (s: string) => vi.useFakeTimers({ now: new Date(京(s)), toFake: ["Date"] });
afterEach(() => { vi.useRealTimers(); });

describe("时段smart（指定回复时间）", () => {
  it("同一天只写结束钟点；跨天两头都写；只填一头写「前后」「前」；远处（昨天、N 天前、几月几日）也补钟点（H-A 审查：回复时限钟点有用）；都没有 = null", () => {
    现在是("2026-11-21 12:00");
    expect(时段smart(京("2026-11-21 21:00"), 京("2026-11-21 22:00"))).toBe("今天 21:00 – 22:00");
    expect(时段smart(京("2026-11-21 21:00"), 京("2026-11-22 09:00"))).toBe("今天 21:00 – 明天 09:00");
    expect(时段smart(京("2026-11-20 21:00"), 京("2026-11-20 22:00"))).toBe("昨天 21:00 – 22:00");
    expect(时段smart(京("2026-11-18 21:00"), 京("2026-11-18 22:00"))).toBe("3 天前 21:00 – 22:00");
    // 后天及以后、过去一周以上：日期 + 钟点
    expect(时段smart(京("2026-11-25 21:00"), 京("2026-11-25 22:00"))).toBe("11 月 25 日 21:00 – 22:00");
    expect(时段smart(京("2026-11-10 09:00"), 京("2026-11-10 10:00"))).toBe("11 月 10 日 09:00 – 10:00");
    expect(时段smart(京("2026-11-25 21:00"), null)).toBe("11 月 25 日 21:00 前后");
    expect(时段smart(null, 京("2026-11-25 22:00"))).toBe("11 月 25 日 22:00 前");
    expect(时段smart(京("2026-11-21 21:00"), null)).toBe("今天 21:00 前后");
    expect(时段smart(null, 京("2026-11-22 09:00"))).toBe("明天 09:00 前");
    expect(时段smart(null, null)).toBeNull();
  });

  it("跨年：12-31 23:50 – 01-01 00:10 按北京日界线分两天，跨年那头不当成今年", () => {
    现在是("2026-12-31 23:55");
    expect(时段smart(京("2026-12-31 23:50"), 京("2027-01-01 00:10"))).toBe("今天 23:50 – 明天 00:10");
    现在是("2027-01-01 00:20");
    expect(时段smart(京("2026-12-31 23:50"), 京("2027-01-01 00:10"))).toBe("昨天 23:50 – 今天 00:10");
    现在是("2027-01-20 09:00");
    expect(时段smart(京("2026-12-31 23:50"), 京("2027-01-01 00:10"))).toBe("2026 年 12 月 31 日 23:50 – 1 月 1 日 00:10");
  });
});

describe("首页待办行用 ISO，不用短串", () => {
  it("待回复客户：跨年那条用 始 / 终 写「昨天 23:50 – 今天 00:10」；短串（服务端那一刻写的、可能没年份）只给换皮主题和旧数据", () => {
    现在是("2027-01-01 00:20");
    // 服务端在 2026-12-31 写的短串，开始那头没年份（「12-31 23:50」）：到了 2027 年从它认回会当成 2027-12-31，所以前端只用 ISO
    const 短 = 指定回复文字(new Date(京("2026-12-31 23:50")), new Date(京("2027-01-01 00:10")), new Date(京("2026-12-31 23:55")));
    expect(短).toBe("12-31 23:50 – 2027-01-01 00:10");
    const html = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p", name: "某项目", 时: 短, 始: 京("2026-12-31 23:50"), 终: 京("2027-01-01 00:10") } } }));
    expect(html).toContain('<span class="home-cth-todo-time">指定回复 昨天 23:50 – 今天 00:10</span>');
    expect(html).toContain("待回复客户 1 条");
    // 没有 ISO（旧数据）：照摆短串
    expect(renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p", name: "某项目", 时: "11-21 21:00 – 22:00" } } }))).toContain("指定回复 11-21 21:00 – 22:00");
  });

  it("按分配超时：始 = 计时起点，带钟点「昨天 23:50 分配」", () => {
    现在是("2027-01-01 00:20");
    const html = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 超时: 1, 最早: { projectId: "p", name: "某项目", 时: 短时刻(new Date(京("2026-12-31 23:50")), new Date(京("2026-12-31 23:55")))!, 始: 京("2026-12-31 23:50"), 终: null, 超时: true, 分配话: "分配后 1 小时未跟进" } } }));
    expect(html).toContain('<span class="home-cth-todo-time">昨天 23:50 分配</span> · 某项目 · 分配后 1 小时未跟进');
    expect(html).toContain("（超时 1 条）");
  });

  it("待分配新线索：用 最早At；跨年 12-31 23:50 在 01-01 看是「昨天」（别的待办照规范不带钟点）", () => {
    现在是("2027-01-01 00:20");
    const html = renderToStaticMarkup(createElement(AwaitAssignTodo, { 数据: { 条数: 2, 最早: "12-31 23:50", 最早At: 京("2026-12-31 23:50") } }));
    expect(html).toContain('最早 <span class="home-cth-todo-time">昨天</span>');
    现在是("2027-01-01 00:20");
    expect(renderToStaticMarkup(createElement(AwaitAssignTodo, { 数据: { 条数: 2, 最早: "2027-01-01 00:10", 最早At: 京("2027-01-01 00:10") } }))).toContain('<span class="home-cth-todo-time">今天 00:10</span>');
  });
});

/**
 * 复盘「任务」页签的到期（设计语言 R-B）：没定钟点的（明确钟点 = false；旧数据 null 且在零点，同提醒 lib/reminders.ts 定了时刻）只写日子，
 * 今天 / 明天也不带「00:00」（3703 实操：只定了日子的跟进计划写成「明天 00:00」）；定了钟点的远处补钟点；跨年带年份
 */
describe("到期字（复盘任务页签的到期）", () => {
  it.each([
    ["今天", "2026-11-21"],
    ["明天", "2026-11-22"],
    ["昨天", "2026-11-20"],
  ])("%s：没定钟点（false / 旧数据 null 零点）只写日子不带钟点，定了钟点带钟点", (叫, 日) => {
    现在是("2026-11-21 12:00");
    expect(到期字(京(`${日} 00:00`), false)).toBe(叫);
    expect(到期字(京(`${日} 00:00`), null)).toBe(叫);
    // 明确钟点 = false 时就算存的不是零点也不写钟点
    expect(到期字(京(`${日} 15:30`), false)).toBe(叫);
    expect(到期字(京(`${日} 00:00`), true)).toBe(`${叫} 00:00`);
    // 旧数据不在零点 = 当时定了钟点（同提醒口径）
    expect(到期字(京(`${日} 15:30`), null)).toBe(`${叫} 15:30`);
  });

  it("远处补钟点；跨年带年份，和同页别的日期同一种写法（U318）", () => {
    现在是("2026-11-21 12:00");
    expect(到期字(京("2026-11-18 15:00"), true)).toBe("3 天前 15:00");
    expect(到期字(京("2026-11-25 09:30"), null)).toBe("11 月 25 日 09:30");
    expect(到期字(京("2026-11-25 00:00"), null)).toBe("11 月 25 日");
    expect(到期字(京("2000-10-26 09:30"), true)).toBe("2000 年 10 月 26 日 09:30");
    expect(到期字(京("2000-10-26 00:00"), false)).toBe("2000 年 10 月 26 日");
  });
});

describe("剩余话（E-597 四.1：写剩余时间，不只写钟点）", () => {
  const 现 = 京("2026-12-01 10:00");
  const 后 = (分: number, 秒 = 0) => new Date(new Date(现).getTime() + 分 * 60_000 + 秒 * 1000);
  it("不足 1 小时只写分；整小时不写 0 分；小时加分；满 24 小时写天（跨夜 / 周末顺延）", () => {
    expect(剩余话(后(25), 现)).toBe("还剩 25 分");
    expect(剩余话(后(60), 现)).toBe("还剩 1 小时");
    expect(剩余话(后(200), 现)).toBe("还剩 3 小时 20 分");
    expect(剩余话(后(1440 + 180), 现)).toBe("还剩 1 天 3 小时");
    expect(剩余话(后(2 * 1440), 现)).toBe("还剩 2 天");
  });
  it("分钟向下取整；不足 1 分钟、刚好到点、已过都写「已超时」", () => {
    expect(剩余话(后(1, 59), 现)).toBe("还剩 1 分");
    expect(剩余话(后(0, 59), 现)).toBe("已超时");
    expect(剩余话(后(0), 现)).toBe("已超时");
    expect(剩余话(后(-30), 现)).toBe("已超时");
  });
  it("跨天（北京周五 20:00 起的 4 个计时小时 = 周一 10:00）：照截止减现在，不重算计时规则", () => {
    expect(剩余话(京("2026-12-07 10:00"), 京("2026-12-04 20:00"))).toBe("还剩 2 天 14 小时");
  });
  it("不传现在 = 真实时钟（钉 Date 后跟着走）", () => {
    现在是("2026-12-01 10:00");
    expect(剩余话(京("2026-12-01 13:20"))).toBe("还剩 3 小时 20 分");
  });
});

describe("ReplyDueTodo 有截止：写剩余时间，钟点在悬停", () => {
  it("带 截止于：显示「还剩 N」，悬停有钟点；不带：照旧写时间段和截止话", () => {
    现在是("2026-12-01 10:00");
    const 带 = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p1", name: "甲公司线索", 时: "—", 始: null, 终: null, 分配话: "待首步跟进", 截止话: "请在 今天 13:20 前记录一条有效沟通", 截止于: 京("2026-12-01 13:20") } } }));
    expect(带).toContain("待首步跟进，还剩 3 小时 20 分");
    const 停 = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p1", name: "甲公司线索", 时: "—", 始: null, 终: null, 分配话: "待首步跟进", 截止话: "停表中，暂不计时" } } }));
    expect(停.replace(/<[^>]+>/g, "")).toContain("待首步跟进 · 停表中，暂不计时 · 甲公司线索");
    expect(停).not.toContain("— 分配");
    expect(带).not.toContain("未跟进");
    expect(带).toContain("今天 13:20 前记录");
    expect(带).not.toContain("— 起算");
    const 无 = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p1", name: "乙", 时: "12-01 12:00 – 13:00", 始: 京("2026-12-01 12:00"), 终: 京("2026-12-01 13:00") } } }));
    expect(无).toContain("指定回复 今天 12:00 – 13:00");
    expect(无).not.toContain("还剩");
  });
  it("已过截止（页面停留到点）写「已超时」", () => {
    现在是("2026-12-01 14:00");
    const h = renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 超时: 1, 最早: { projectId: "p1", name: "甲", 时: "x", 超时: true, 截止话: "请在 今天 13:20 前记录一条有效沟通", 截止于: 京("2026-12-01 13:20") } } }));
    expect(h).toContain("已超时");
  });
});

describe("ReplyDueTodo「去联系」停在沟通卡（T-1564）", () => {
  const 出 = (项目去?: string) => renderToStaticMarkup(createElement(ReplyDueTodo, { 数据: { 条数: 1, 最早: { projectId: "p", name: "某项目", 时: "11-21 21:00 – 22:00", 项目去 } } }));
  it("地址不带 ?project= 和带的都拼对", () => {
    expect(出()).toContain('href="/projects/p?card=project-follow#project-follow"');
    expect(出("/customers/c?project=p")).toContain('href="/customers/c?project=p&amp;card=project-follow#project-follow"');
  });
});
