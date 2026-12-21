/**
 * T-0423 接收设置分档（E-1414 / E-1416 选 A）· 连库用例：
 * 标准版只认「接收新线索」一个开关；接收日历、单日点亮、请假起止、夜间 / 周末 / 节假日三个时段开关挂付费开关 receive-calendar。
 * 付费开关关着：分配侧只看「接收」（请假、点灭、周末假日关都不挡分配），计时侧用旧口径（夜里、休息日一律顺延）；开着：照原来细判断。
 * 日子全从「今天往后现扫」，时钟用注入的时刻，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 设停表开关, 存停表设置, 加请假, 设日例外, 停表不接收原因, 停表不接收名单, 读停表版本 } from "@/lib/enterprise/stop-clock-settings";
import { 接收日历开着, 付费项被拦话, 付费项们 } from "@/lib/enterprise/receive-tier";

const 日 = 24 * 3600 * 1000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
async function 找日(休息: boolean): Promise<string> {
  await 刷新公司自定日();
  for (let i = 1; i < 800; i++) {
    const d = new Date(今天零点() + i * 日);
    if (是工作日(北京日(d)) !== 休息) return 北京日(d);
  }
  throw new Error("日历里找不到这种日子");
}
const 中午 = (d: string) => 北京时刻(`${d} 12:00`);
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 付费 = async (开: boolean | undefined) => { await 写能力开关("receive-calendar", 开); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 设停表开关(true, new Date(今天零点() - 30 * 日));
});
afterEach(() => { vi.unstubAllEnvs(); 设公司自定日([]); invalidateSettingsCache(); 清能力缓存(); });

describe("1 付费开关本身：没设 = 关，显式 true 才开", () => {
  it("没设 / false = 关；true = 开", async () => {
    expect(接收日历开着()).toBe(false);
    await 付费(false); expect(接收日历开着()).toBe(false);
    await 付费(true); expect(接收日历开着()).toBe(true);
  });
});

describe("2 分配侧：标准版只看「接收」", () => {
  it("请假中：标准版照分（请假是付费项），付费开着才挡", async () => {
    const u = await 建人("请假人");
    const d = await 找日(false);
    await 加请假(u, d, d, 中午(d));
    await 付费(false);
    expect(await 停表不接收原因(u, 中午(d)), "标准版请假不挡分配").toBeNull();
    expect(await 停表不接收名单(中午(d)), "名单里也没有他").not.toContain(u);
    await 付费(true);
    expect(await 停表不接收原因(u, 中午(d)), "付费开着：请假中不接收").toBe("请假中");
    expect(await 停表不接收名单(中午(d))).toContain(u);
  });
  it("休息日关了周末接收 / 点灭某天：标准版照分，付费开着才挡", async () => {
    const u = await 建人("周末人");
    const 休 = await 找日(true);
    await 存停表设置(u, { 周末: false, 节假日: false }, 中午(休));
    await 付费(false);
    expect(await 停表不接收原因(u, 中午(休)), "标准版休息日关了也照分").toBeNull();
    await 付费(true);
    expect(await 停表不接收原因(u, 中午(休)), "付费开着：周末假日不接收").toBe("周末假日");
    await 存停表设置(u, { 周末: true, 节假日: true }, 中午(休));
    await 设日例外(u, 休, false, 中午(休));
    expect(await 停表不接收原因(u, 中午(休)), "付费开着：点灭").toBe("这天设了不接收");
    await 付费(false);
    expect(await 停表不接收原因(u, 中午(休)), "标准版点灭不挡").toBeNull();
  });
  it("接收关了：标准版和付费版都不接收（标准版唯一的开关）", async () => {
    const u = await 建人("关接收");
    const d = await 找日(false);
    await 存停表设置(u, { 接收: false }, 中午(d));
    for (const 开 of [false, true, undefined]) {
      await 付费(开);
      expect(await 停表不接收原因(u, 中午(d)), `付费开关 ${String(开)}`).toBe("关了");
      expect(await 停表不接收名单(中午(d))).toContain(u);
    }
  });
});

describe("3 计时侧：标准版用旧口径（夜里、休息日一律顺延，请假和点亮不算）", () => {
  it("付费关：版本表里最后一份是 接收 + 其余全关、无请假无例外；付费开：按本人存的", async () => {
    const u = await 建人("计时人");
    const d = await 找日(false);
    await 存停表设置(u, { 周末: true, 节假日: true, 夜间: true }, 中午(d));
    await 加请假(u, d, d, 中午(d));
    const 休 = await 找日(true);
    await 设日例外(u, 休, true, 中午(d));
    await 付费(false);
    const 窄 = (await 读停表版本(u, 中午(d))).at(-1)!.上下文;
    expect(窄.设置, "标准版：只剩接收").toEqual({ 接收: true, 夜间: false, 周末: false, 节假日: false, 请假: false });
    expect(窄.请假).toEqual([]);
    expect(窄.日例外).toEqual({});
    await 付费(true);
    const 宽 = (await 读停表版本(u, 中午(d))).at(-1)!.上下文;
    expect(宽.设置).toEqual({ 接收: true, 夜间: true, 周末: true, 节假日: true, 请假: false });
    expect(宽.请假).toEqual([{ 起: d, 止: d }]);
    expect(宽.日例外[休]).toBe(true);
  });
  it("标准版接收关了：计时侧仍停表（接收 = 关保留）", async () => {
    const u = await 建人("停表人");
    const d = await 找日(false);
    await 存停表设置(u, { 接收: false }, 中午(d));
    await 付费(false);
    expect((await 读停表版本(u, 中午(d))).at(-1)!.上下文.设置.接收).toBe(false);
  });
});

describe("4 付费项改动被拦：接收之外的任何一项都要付费开着", () => {
  it("付费项们 = 夜间 / 周末 / 节假日 / 请假；只改「接收」不拦；带付费项的按付费开关判", async () => {
    expect([...付费项们].sort()).toEqual(["夜间", "节假日", "请假", "周末"].sort());
    await 付费(false);
    expect(付费项被拦话({ 接收: false })).toBeNull();
    expect(付费项被拦话({ 接收: true, 周末: false })).toMatch(/付费/);
    expect(付费项被拦话({ 请假: true })).toMatch(/付费/);
    expect(付费项被拦话("日历")).toMatch(/付费/);
    await 付费(true);
    expect(付费项被拦话({ 夜间: true, 请假: true })).toBeNull();
    expect(付费项被拦话("日历")).toBeNull();
  });
});
