/** T-1515：新建计划原话没说钟点，时间照填、卡上写明。时钟固定注入，数据编造。 */
import { describe, expect, it } from "vitest";
import { 标默认钟点, 话里有钟点 } from "@/lib/agent/plan-keep-clock";
import { 钟点注 } from "@/lib/agent/plan-clock-note";
import { 卡_已写入 } from "@/packs/feishu/lib/feishu-card";
import { 北京墙钟转时刻 } from "@/lib/project-core/time-fields";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 北京日(1_800_000_000_000);
const 时 = 北京墙钟转时刻(`${天} 14:00`)!.toISOString();
const 卡 = { kind: "add_plan", subject: "致电", plannedAt: 时 };
const 注 = "没说几点，先按 14:00，可以改";
const 标 = (问题: string, 依据 = "明天", 前问?: string[], 给 = 卡) => 钟点注(标默认钟点(给, { 问题, 前问 }, 依据));

describe("新建计划没说钟点", () => {
  it("明天下午联系：写明", () => expect(标("明天下午联系编造公司", "明天下午")).toBe(注));
  it.each(["明天下午 3 点联系", "明天 15:00 联系", "明天三点半联系", "两小时后联系", "明天2PM联系", "联系编造公司 15:00", "给编造公司打电话\n15:00", "12-30 15:00", "明天 14.30 联系", "联系甲公司 15:00\n联系乙公司 16:30\n都帮我记上"])("%s：不写", (话) => {
    expect(话里有钟点(话)).toBe(true);
    expect(标(话)).toBe("");
  });
  it("这轮只回「好的」：连前问一起看", () => {
    expect(标("好的，排吧", "明天", ["明天下午三点联系编造公司"])).toBe("");
    expect(标("明天联系编造公司", "明天", ["提醒我下午五点开会"])).toBe(注);
  });
  it("分不清是不是消息头的时分：宁可不写；金额不算钟点", () => {
    expect(标("王先生 00:10\n明天下午联系我\n我 00:12\n好的", "明天下午")).toBe("");
    expect(标("明天下午联系，报 14.30 元", "明天下午")).toBe(注);
  });
  it("只有日期、拿不到原话、旧卡没标记、改期卡、人改过时间：都不写", () => {
    expect(标("明天联系", "明天", undefined, { ...卡, plannedAt: 天 })).toBe("");
    expect(钟点注(标默认钟点(卡, {}, "明天"))).toBe("");
    expect(钟点注(卡)).toBe("");
    const 标过 = 标默认钟点(卡, { 问题: "明天联系" }, "明天");
    expect(钟点注({ ...标过, 改下一步: { 项目: "p" } })).toBe("");
    expect(钟点注({ ...标过, plannedAt: 北京墙钟转时刻(`${天} 16:00`)!.toISOString() })).toBe("");
  });
  it("飞书待办行带这一句；旧卡不带", () => {
    const 画 = (项: object) => JSON.stringify(卡_已写入({ 客户名: "编造公司", 要点: "x", 项们: [], 待办: [{ subject: "致电", plannedAt: 时, ...项 }] }));
    expect(画({ 默认钟点: "14:00" })).toContain(注);
    expect(画({})).not.toContain("没说几点");
  });
});
