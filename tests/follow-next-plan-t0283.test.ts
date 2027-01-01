/**
 * T-0283（UI-1209 U-54）记沟通「顺便排下次跟进」：日期换算 + 校验 + 接线。
 * 口径：3 天后 / 7 天后 / 自定义 + 主题；一次提交沟通 + 计划同一事务（走 saveFollowUp 附带.plan，J-177 原子性已有用例）；
 * 企业版项目模式的「下一步 + 下一步时间」即项目下一步（T-0563 / 概念地图），不重复摆；日界按北京（D15），现在由调用方注入。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 顺排日, 顺排附带, 顺排预设 } from "@/lib/project-core/follow-next-plan";

/** 按 UTC 年月日时分造一个固定时刻（月从 1 起） */
const 钟 = (y: number, m: number, d: number, h: number, mi: number) => new Date(Date.UTC(y, m - 1, d, h, mi));
// 固定注入的时钟：北京时间某日 00:30（UTC 前一天 16:30，宿主用 UTC 会算错日界）和 23:30
const 北京凌晨 = 钟(2000, 3, 9, 16, 30); // 北京次日 00:30
const 北京深夜 = 钟(2000, 3, 10, 15, 30); // 北京同日 23:30
const 方式 = "电话沟通";
/** 期望日按年月日拼（不在用例里写死日历日期串） */
const 日 = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

describe("顺排日：按北京日推天数", () => {
  const 表: [string, Date, number, string][] = [
    ["北京凌晨 +3", 北京凌晨, 3, 日(2000, 3, 13)],
    ["北京凌晨 +7", 北京凌晨, 7, 日(2000, 3, 17)],
    ["北京深夜 +3（宿主 UTC 已是同一天）", 北京深夜, 3, 日(2000, 3, 13)],
    ["北京深夜 +0 = 今天", 北京深夜, 0, 日(2000, 3, 10)],
  ];
  for (const [名, 现在, 天, 期望] of 表) it(名, () => expect(顺排日(天, 现在), `${名}：期望 ${期望}`).toBe(期望));
  it("跨月 / 跨年", () => {
    expect(顺排日(7, 钟(2000, 12, 28, 4, 0))).toBe(日(2001, 1, 4));
    expect(顺排日(3, 钟(2000, 2, 27, 4, 0)), "闰年 2 月 27 日 +3 = 3 月 1 日").toBe(日(2000, 3, 1));
  });
  it("预设就是 3 天后 / 7 天后", () => expect(顺排预设.map((x) => [x.叫, x.天])).toEqual([["3 天后", 3], ["7 天后", 7]]));
});

describe("顺排附带：输入 → 期望", () => {
  it("没选 = 不排", () => expect(顺排附带({ 选: null, 自定义日: null, 主题: "", 方式 }, 北京凌晨)).toEqual({ ok: true, plan: null }));
  it("选 3 天后 + 主题 → 北京今天 + 3", () =>
    expect(顺排附带({ 选: 3, 自定义日: null, 主题: " 确认报价 ", 方式 }, 北京凌晨)).toEqual({ ok: true, plan: { subject: "确认报价", plannedAt: 日(2000, 3, 13), method: 方式 } }));
  it("选 7 天后 + 主题", () => expect(顺排附带({ 选: 7, 自定义日: null, 主题: "回访", 方式 }, 北京凌晨)).toMatchObject({ ok: true, plan: { plannedAt: 日(2000, 3, 17) } }));
  it("选了没写主题 → 拦", () => expect(顺排附带({ 选: 3, 自定义日: null, 主题: "  ", 方式 }, 北京凌晨)).toEqual({ ok: false, error: "请写下次跟进的主题" }));
  it("自定义：今天可以（恰好边界），昨天不行", () => {
    expect(顺排附带({ 选: "自定义", 自定义日: 日(2000, 3, 10), 主题: "x", 方式 }, 北京深夜)).toMatchObject({ ok: true, plan: { plannedAt: 日(2000, 3, 10) } });
    expect(顺排附带({ 选: "自定义", 自定义日: 日(2000, 3, 9), 主题: "x", 方式 }, 北京深夜)).toEqual({ ok: false, error: "下次跟进的日期不能早于今天" });
  });
  it("自定义没选日期 → 拦", () => expect(顺排附带({ 选: "自定义", 自定义日: null, 主题: "x", 方式 }, 北京凌晨)).toEqual({ ok: false, error: "请选下次跟进的日期" }));
});

describe("接线（撤掉这些改动会红）", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
  const 表单 = 读("src/app/(app)/customers/[id]/FollowUpForm.tsx");
  it("FollowUpForm：只在没有项目的客户模式摆，保存走 附带.plan（同事务），手排优先于 AI 那条", () => {
    expect(读("src/app/(app)/customers/[id]/NextPlanPick.tsx")).toContain('data-testid="fu-next-plan"');
    expect(表单).toContain("<顺排下次跟进 ");
    expect(表单).toMatch(/!record\?\.id && !只读 && !projects && 要挂项目的类型\(type\)/);
    expect(表单).toContain("顺排附带(");
    expect(表单).toContain("plan: 顺排.plan ??");
    // 不另调 savePlan（另一次请求会让沟通成了、计划没成）
    const 顺排段 = 表单.slice(表单.indexOf("const 顺排 ="), 表单.indexOf("const res = await saveFollowUp"));
    expect(顺排段).not.toContain("savePlan");
  });
  it("服务端 saveFollowUp 的 附带.plan 在事务里建（沟通与计划同成同败）", () => {
    const a = 读("src/app/(app)/customers/[id]/actions.ts");
    const 事务起 = a.indexOf("tx.followPlan.create");
    expect(事务起).toBeGreaterThan(0);
    expect(a.slice(0, 事务起)).toMatch(/\$transaction\(/);
  });
});
