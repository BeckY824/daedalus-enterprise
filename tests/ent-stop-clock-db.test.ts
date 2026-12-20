/**
 * 按人停表（T-0423 前半）· 设置读写、总开关、关着和现在逐分钟一致（对拍）、分配侧读同一份设置。
 * 日期全从「今天往后现扫出来的工作日 / 休息日」偏移，不写死日历日期；随机用固定种子。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰, 下一天 } from "@/lib/enterprise/cn-workday";
import { 存本人接收, 读本人接收, 读本人接收表, 本人不接收名单, 本人不接收问题, 本人接收key } from "@/lib/enterprise/receive-self";
import { 首条步后 } from "@/lib/enterprise/reply-overdue";
import { setSetting } from "@/lib/settings";
import {
  停表开着, 设停表开关, 读停表起, 认停表设置, 存停表设置, 加请假, 改请假, 删请假, 设日例外, 读停表上下文, 下一步时刻, 能改停表, 停表此刻不接收,
} from "@/lib/enterprise/stop-clock-settings";
import { 默认停表设置, 走表毫秒 } from "@/lib/enterprise/stop-clock-engine";

const 日 = 24 * 3600 * 1000;
const 日A = 北京日期(3);
const 日B = 北京日期(4);
const 日C = 北京日期(8);
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
const 分 = 60_000;
async function 找日(休息: boolean, 起偏 = 0): Promise<Date> {
  await 刷新公司自定日();
  const 起 = 今天零点() + 起偏 * 日;
  for (let i = 0; i < 800; i++) {
    const d = new Date(起 + i * 日);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
const 北京零点 = (d: Date) => new Date(Date.parse(`${北京日(d)}T00:00:00+08:00`));
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; await 写能力开关("receive-calendar", true); invalidateSettingsCache(); /* 这些用例测的是付费档细判断：先开付费开关（分档见 ent-stop-clock-tier-db） */ });
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("现有设置不丢、读同一份", () => {
  it("老格（只有 接收 / 周末假日接收）换算后：周末、节假日都跟周末假日接收走，夜间关、请假不接收", () => {
    expect(认停表设置({ 接收: true, 周末假日接收: false })).toEqual({ 接收: true, 夜间: false, 周末: false, 节假日: false, 请假: false });
    expect(认停表设置({ 接收: false, 周末假日接收: true })).toEqual({ 接收: false, 夜间: false, 周末: true, 节假日: true, 请假: false });
    expect(认停表设置(undefined)).toEqual(默认停表设置);
  });
  it("存新开关只动这一格：别人的格、老字段原样；老接口 读本人接收 同步看到", async () => {
    const a = await 建人("甲");
    const b = await 建人("乙");
    await 存本人接收(b, { 接收: false, 周末假日接收: true });
    await 存本人接收(a, { 周末假日接收: false });
    const 旁 = (await 读本人接收表())[b];
    await 存停表设置(a, { 周末: true, 节假日: false, 夜间: true });
    expect((await 读本人接收表())[b]).toEqual(旁);
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: true }); // 周末 || 节假日
    expect(认停表设置((await 读本人接收表())[a])).toEqual({ 接收: true, 夜间: true, 周末: true, 节假日: false, 请假: false });
    await 存停表设置(a, { 周末: false });
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: false });
  });
  it("老接口 存本人接收 之后新字段不被冲掉（只改老两项）", async () => {
    const a = await 建人("甲");
    await 存停表设置(a, { 夜间: true, 节假日: false });
    await 存本人接收(a, { 接收: false });
    const 格 = (await 读本人接收表())[a] as Record<string, unknown>;
    expect(格.夜间接收).toBe(true);
    expect(格.节假日接收).toBe(false);
  });
  it("权限：只许本人改自己的（E-1141 第 3 条，225 去掉了系统管理员能改别人的）", () => {
    expect(能改停表("a", "a")).toBe(true);
    expect(能改停表("b", "a")).toBe(false);
  });
});

describe("请假与按天点亮", () => {
  it("增删改、日期校验；只能动自己名下那一段", async () => {
    const a = await 建人("甲");
    const b = await 建人("乙");
    expect(await 加请假(a, `${日A}x`, 日A)).toMatch(/格式/);
    expect(await 加请假(a, 日C, 日A)).toMatch(/不能晚于/);
    expect(await 加请假(a, 日A, 日C)).toBeNull();
    const 行 = await prisma.entReceiveLeave.findFirstOrThrow({ where: { userId: a } });
    expect(await 改请假(b, 行.id, 日A, 日B)).toMatch(/没有/);
    expect(await 改请假(a, 行.id, 日A, 日B)).toBeNull();
    expect((await 读停表上下文(a)).请假).toEqual([{ 起: 日A, 止: 日B }]);
    expect(await 删请假(a, 行.id)).toBe(true);
    expect((await 读停表上下文(a)).请假).toEqual([]);
  });
  it("点亮 / 点灭 / 清除", async () => {
    const a = await 建人("甲");
    const 休 = 北京日(await 找日(true)); // 点亮 / 点灭只许休息日；日A 是今天往后第 3 天，碰上工作日就被拒（原来写死偏移，是个随日期红的隐患）
    await 设日例外(a, 休, false);
    await 设日例外(a, 休, true);
    expect((await 读停表上下文(a)).日例外).toEqual({ [休]: true });
    await 设日例外(a, 休, null);
    expect((await 读停表上下文(a)).日例外).toEqual({});
  });
});

describe("总开关：默认关；打开记起点；关着分配侧不多拦", () => {
  it("默认关；打开记起点（注入时钟）；再关", async () => {
    expect(await 停表开着()).toBe(false);
    expect(await 读停表起()).toBeNull();
    const S = new Date(今天零点() - 3 * 日);
    await 设停表开关(true, S);
    expect(await 停表开着()).toBe(true);
    expect((await 读停表起())?.getTime()).toBe(S.getTime());
    await 设停表开关(false, new Date(今天零点()));
    expect(await 停表开着()).toBe(false);
  });
  it("分配侧：请假中的人，开关关着照旧能分、开着不能分；点灭那天同理；名单同一份", async () => {
    const a = await 建人("甲");
    const 工作 = await 找日(false);
    const 日串 = 北京日(工作);
    await 存本人接收(a, { 接收: true, 周末假日接收: true });
    await 加请假(a, 日串, 日串);
    expect(await 本人不接收问题(a, 工作)).toBeNull();
    expect(await 本人不接收名单(工作)).not.toContain(a);
    await 设停表开关(true, new Date(今天零点()));
    expect(await 本人不接收问题(a, 工作)).not.toBeNull();
    expect(await 本人不接收名单(工作)).toContain(a);
    // 主动领取不看请假（只拦「接收 = 关」，和原来一样）
    expect(await 本人不接收问题(a, 工作, "主动")).toBeNull();
  });
  it("分配侧周末 / 节假日分开：只开周末的人，休息日若是周一到周五放假则不接", async () => {
    const a = await 建人("甲");
    await 存停表设置(a, { 周末: true, 节假日: false });
    await 设停表开关(true, new Date(今天零点()));
    let 假日: Date | null = null;
    let 周末日: Date | null = null;
    for (let i = 0; i < 800 && !(假日 && 周末日); i++) {
      const d = new Date(今天零点() + i * 日);
      const 串 = 北京日(d);
      if (是工作日(串)) continue;
      const 周 = new Date(`${串}T00:00:00Z`).getUTCDay();
      if (周 === 0 || 周 === 6) 周末日 ??= d; else 假日 ??= d;
    }
    if (周末日) expect(await 停表此刻不接收(a, 周末日)).toBe(false);
    if (假日) expect(await 停表此刻不接收(a, 假日)).toBe(true);
  });
});

describe("关着和现在逐分钟一致（对拍）", () => {
  it("随机 200 组起止时刻：开关关时 下一步时刻 = 首条步后（现有算法）", async () => {
    设公司自定日([]);
    设免打扰({ 起: 22, 止: 8.5 }, undefined);
    const 基 = (await 找日(false)).getTime();
    let 种 = 20261216;
    const 随 = () => ((种 = (种 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const c = await 读停表上下文("无此人");
    for (let i = 0; i < 200; i++) {
      const 前 = new Date(基 + Math.floor(随() * 300 * 24 * 60) * 分);
      expect(下一步时刻(false, 前, 30, c)?.getTime()).toBe(首条步后(前).getTime());
    }
  });
  it("开关开、设置全关（旧口径）时：与旧算法只在「落在夜里 / 休息日的那一步」不同（停了接着算，而不是推到 08:30 重来）——有例有据", async () => {
    设公司自定日([]);
    设免打扰({ 起: 22, 止: 8.5 }, undefined);
    const 工作 = await 找日(false);
    const 零 = 北京零点(工作).getTime();
    const c = { ...(await 读停表上下文("无此人")), 设置: { 接收: true, 夜间: false, 周末: false, 节假日: false, 请假: false } };
    const 前 = new Date(零 + 21.5 * 3600_000 + 20 * 分); // 21:50
    // 新：10 分钟走到 22:00，剩 20 分钟，下一个接收时段起点（下一个工作日 08:30，中间若是休息日则更晚）+ 20 分钟
    const 新 = 下一步时刻(true, 前, 30, c, new Date(前.getTime() - 60 * 分))!; // 247：开启时刻没记到 = 旧算法，所以这里给一个早于起点的开启时刻
    expect(走表毫秒(前, 新, c)).toBe(30 * 分);
    expect(新.getTime()).toBeGreaterThanOrEqual(首条步后(前).getTime());
  });
});
