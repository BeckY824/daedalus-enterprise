/**
 * T-0423 后半 · 接收月历与首页状态：月历按天的日类型 / 接收 / 点亮点灭 / 请假；首页状态一句话的各档。日子从「今天往后现扫」，时钟注入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 设停表开关, 存停表设置, 加请假, 设日例外 } from "@/lib/enterprise/stop-clock-settings";
import { 读月历, 接收状态话, 我的接收状态, 夜里话 } from "@/lib/enterprise/receive-calendar";

const 日 = 24 * 3600 * 1000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
async function 找日(休息: boolean): Promise<string> {
  await 刷新公司自定日();
  for (let i = 1; i < 800; i++) { const d = new Date(今天零点() + i * 日); if (是工作日(北京日(d)) !== 休息) return 北京日(d); }
  throw new Error("日历里找不到这种日子");
}
const 中午 = (d: string) => 北京时刻(`${d} 12:00`);
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
beforeEach(async () => { await resetDb(); invalidateSettingsCache(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { vi.unstubAllEnvs(); 设公司自定日([]); invalidateSettingsCache(); });

describe("接收状态话（纯函数）", () => {
  const 底 = { 付费: true, 接收: true, 暂停: false, 今天接收: true, 今天请假: false, 夜间接收: false, 夜里: "22:00–08:30" };
  it("正常 / 夜间免打扰 / 夜间也接收", () => {
    expect(接收状态话(底)).toMatchObject({ 语气: "ok", 短: "正常接收线索 · 夜间 22:00–08:30 免打扰" });
    expect(接收状态话({ ...底, 夜间接收: true }).短).toBe("正常接收线索 · 夜间也接收");
    expect(接收状态话({ ...底, 夜里: null }).短).toBe("正常接收线索");
  });
  it("关了 / 暂停（暂停压过关了）/ 请假 / 休息日不接收", () => {
    expect(接收状态话({ ...底, 接收: false })).toMatchObject({ 语气: "warn", 短: "已关闭接收新线索" });
    expect(接收状态话({ ...底, 接收: false, 暂停: true })).toMatchObject({ 语气: "err", 短: "接收已暂停" });
    expect(接收状态话({ ...底, 今天请假: true, 今天接收: false }).短).toBe("请假中 · 暂不接收");
    expect(接收状态话({ ...底, 今天接收: false }).短).toBe("今天不接收线索");
  });
  it("标准版：只说开 / 关，不提请假、休息日、夜间也接收", () => {
    const 标 = { ...底, 付费: false };
    expect(接收状态话({ ...标, 今天请假: true, 今天接收: false, 夜间接收: true }).短).toBe("正常接收线索 · 夜间 22:00–08:30 免打扰");
    expect(接收状态话({ ...标, 接收: false }).短).toBe("已关闭接收新线索");
  });
});

describe("读月历 / 我的接收状态（连库）", () => {
  it("月历：休息日点灭显示 灭 且不接收；请假日 请假 = true；工作日点亮不存在；坏月份 null", async () => {
    const u = await 建人("月历人");
    const 休 = await 找日(true);
    const 工 = await 找日(false);
    await 设日例外(u, 休, false, 中午(休));
    await 加请假(u, 工, 工, 中午(休));
    const 月 = 休.slice(0, 7);
    const 历 = (await 读月历(u, 月, 中午(休)))!;
    expect(历.天们[0]!.日).toBe(`${月}-01`);
    expect(历.天们.every((d) => d.日.startsWith(月))).toBe(true);
    const 休天 = 历.天们.find((d) => d.日 === 休)!;
    expect(休天, `休息日 ${休}`).toMatchObject({ 点: "灭", 接收: false });
    expect(休天.类 === "周末" || 休天.类 === "节假日").toBe(true);
    const 工月 = (await 读月历(u, 工.slice(0, 7), 中午(休)))!;
    expect(工月.天们.find((d) => d.日 === 工)).toMatchObject({ 请假: true, 接收: false, 类: "工作日" });
    expect(工月.请假段们).toHaveLength(1);
    expect(await 读月历(u, "2026-13", 中午(休))).toBeNull();
    expect(夜里话()).toBe("22:00–08:30");
  });
  it("首页状态：总开关关着 = null；开着 + 付费 + 请假中 = 请假中；付费关 = 正常", async () => {
    const u = 建人("状态人");
    const id = await u;
    const 工 = await 找日(false);
    expect(await 我的接收状态(id, 中午(工)), "总开关没开不画").toBeNull();
    await 设停表开关(true, new Date(今天零点() - 30 * 日));
    await 加请假(id, 工, 工, 中午(工));
    await 写能力开关("receive-calendar", true); invalidateSettingsCache();
    expect((await 我的接收状态(id, 中午(工)))?.短).toBe("请假中 · 暂不接收");
    await 写能力开关("receive-calendar", false); invalidateSettingsCache();
    expect((await 我的接收状态(id, 中午(工)))?.短).toBe("正常接收线索 · 夜间 22:00–08:30 免打扰");
    await 存停表设置(id, { 接收: false }, 中午(工));
    expect((await 我的接收状态(id, 中午(工)))?.短).toBe("已关闭接收新线索");
  });
});
