/**
 * E-926 一：回收次数上限 → 暂停接收（lib/enterprise/recycle-cap.ts）。
 * 时钟全部注入：基准 = 本北京月月初 + 10 日（钉在月中，所有偏移不跨月界），期望值跟着输入时刻算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import {
  存回收上限, 读回收上限, 记回收, 撤回收, 回收暂停们, 回收暂停了, 回收暂停问题, 公海自领问题, 解除回收暂停, 月起点, 暂停接收话,
  回收事件key, 我的回收暂停,
} from "@/lib/enterprise/recycle-cap";
import { 参与状态表 } from "@/lib/enterprise/assign-eta";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";

const 日 = 24 * 3600 * 1000;
const 基 = 月起点(new Date()).getTime() + 10 * 日; // 钉在北京月中：偏移 -5 … +9 日都不跨月，月底跑也不偶发红
const 当时 = (偏日: number) => new Date(基 + 偏日 * 日);
const 北京月初 = (t: Date) => { const w = new Date(t.getTime() + 8 * 3600 * 1000); return Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), 1) - 8 * 3600 * 1000; };

async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 设 = (超时: number | null, 沉睡: number | null, 能自领公海 = true, 现在 = 当时(0)) => 存回收上限({ 超时, 沉睡, 能自领公海 }, 现在);

// 清库不清设置缓存：不清的话上一条用例的「启用于」会漏到下一条，真实时刻一过注入的基准日就红
beforeEach(async () => { await resetDb(); invalidateSettingsCache(); });

describe("设置", () => {
  it("没设 = 不限、不暂停；留空不限；首次存了次数才记启用时刻，之后改上限不动起点", async () => {
    const a = await 建人("甲");
    expect((await 读回收上限()).启用于).toBeNull();
    await 记回收(a, "超时", "x1", 当时(0));
    expect(await 回收暂停了(a, 当时(0))).toBe(false);
    const 首 = await 设(null, null, true, 当时(0));
    expect(首.启用于).toBeNull();
    expect(首.能自领公海).toBe(true);
    expect((await 读回收上限()).能自领公海).toBe(true);
    const 二 = await 设(3, null, true, 当时(1));
    expect(二.启用于).toBe(当时(1).toISOString());
    const 三 = await 设(5, 2, false, 当时(9));
    expect(三.启用于).toBe(当时(1).toISOString());
    expect(三.能自领公海).toBe(false);
  });
  it("M-公海-79 没存过设置：自领公海默认 false（Even 选 B）", async () => {
    expect((await 读回收上限()).能自领公海).toBe(false);
    const a = await 建人("甲");
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 公海自领问题(a, 当时(2))).toContain("回收次数已满");
  });
  it("次数不是 1–999 整数当不限", async () => {
    const r = await 存回收上限({ 超时: 0, 沉睡: 1.5 as number, 能自领公海: true }, 当时(0));
    expect(r.超时).toBeNull();
    expect(r.沉睡).toBeNull();
  });
});

describe("M-公海-78 计次与暂停", () => {
  it("超时、沉睡两格各数各的，任一格到了就暂停；留空的格不管", async () => {
    const a = await 建人("甲");
    await 设(2, 1, true, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 回收暂停了(a, 当时(1))).toBe(false);
    await 记回收(a, "沉睡", "s1", 当时(2));
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
    expect((await 回收暂停们(当时(2))).get(a)).toEqual({ 超时: 1, 沉睡: 1 });
    const b = await 建人("乙");
    await 设(null, 1, true, 当时(0));
    await 记回收(b, "超时", "o2", 当时(1));
    await 记回收(b, "超时", "o3", 当时(1));
    expect(await 回收暂停了(b, 当时(2))).toBe(false);
  });
  it("同一对象不重复记；启用之前的回收不算", async () => {
    const a = await 建人("甲");
    await 记回收(a, "超时", "旧", 当时(-5));
    await 设(1, null, true, 当时(0));
    expect(await 回收暂停了(a, 当时(1))).toBe(false);
    await 记回收(a, "超时", "新", 当时(1));
    await 记回收(a, "超时", "新", 当时(1));
    const 行 = JSON.parse((await prisma.setting.findUnique({ where: { key: 回收事件key } }))!.value) as unknown[];
    expect(行.length).toBe(2);
    expect(await 回收暂停了(a, 当时(1))).toBe(true);
  });
  it("撤销扣回：按前缀删，次数回去、暂停解开", async () => {
    const a = await 建人("甲");
    await 设(1, null, true, 当时(0));
    await 记回收(a, "超时", "overdue:p1:123", 当时(1));
    expect(await 回收暂停了(a, 当时(1))).toBe(true);
    await 撤回收("overdue:p1:");
    expect(await 回收暂停了(a, 当时(1))).toBe(false);
  });
  it("按自然月数：月内满了就停；跨月不自动恢复、不补次数；每月各数各的", async () => {
    const a = await 建人("甲");
    const t0 = 当时(0);
    await 设(2, null, true, 当时(-400));
    await 记回收(a, "超时", "m1", t0);
    expect(await 回收暂停了(a, t0)).toBe(false);
    await 记回收(a, "超时", "m2", t0);
    expect(await 回收暂停了(a, t0)).toBe(true);
    expect(月起点(t0).getTime()).toBe(北京月初(t0));
    const 下月 = new Date(北京月初(t0) + 32 * 日); // 一定落在下一个自然月里
    const 下月初 = new Date(北京月初(下月));
    expect(await 回收暂停了(a, 下月初)).toBe(true); // 不自动恢复
    expect((await 回收暂停们(下月初)).get(a)).toEqual({ 超时: 0, 沉睡: 0 }); // 本月从 0 数
    expect(await 回收暂停了(a, new Date(下月初.getTime() + 400 * 日))).toBe(true);
    // 每月归零：别人上月收回 1 次、本月 1 次，都没到 2 次，不暂停
    const b = await 建人("乙");
    await 记回收(b, "超时", "b1", new Date(北京月初(t0) - 日)); // 上月最后一天，在启用之后
    await 记回收(b, "超时", "b2", t0);
    expect(await 回收暂停了(b, t0)).toBe(false);
  });
  it("首页提示按暂停发生的月份写：当月不带月份；过了月带那个月，次数数那个月的", async () => {
    const a = await 建人("甲");
    const 某时 = (月日: string) => new Date(`2000-${月日}T04:00:00.000Z`);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(某时("01-02"));
    await 设(2, null, true, 某时("01-02"));
    await 记回收(a, "超时", "h1", 某时("02-10"));
    await 记回收(a, "超时", "h2", 某时("02-11"));
    await 记回收(a, "超时", "h3", 某时("02-20"));
    await 记回收(a, "超时", "h4", 某时("03-05"));
    expect(await 我的回收暂停(a, 某时("02-25"))).toEqual({ 次数: 3, 由: "系统管理员" });
    expect(await 我的回收暂停(a, 某时("03-10"))).toEqual({ 次数: 3, 由: "系统管理员", 月: 2 });
    expect(await 我的回收暂停(a, 某时("05-10"))).toEqual({ 次数: 3, 由: "系统管理员", 月: 2 });
    vi.useRealTimers();
  });
  it("确认恢复：解除那刻之前的次数不再算，之后再收回又重新数", async () => {
    const a = await 建人("甲");
    await 设(1, null, true, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
    await 解除回收暂停(a, 当时(3));
    expect(await 回收暂停了(a, 当时(4))).toBe(false);
    // 恢复后从恢复时刻起重数：同月再收回 1 次才满，不翻解除前的旧账
    expect((await 回收暂停们(当时(4))).has(a)).toBe(false);
    await 记回收(a, "超时", "o2", 当时(5));
    expect(await 回收暂停了(a, 当时(6))).toBe(true);
  });
});

describe("各入口用的闸", () => {
  it("到了：回收暂停问题给提示话；没到 null", async () => {
    const a = await 建人("甲");
    await 设(1, null, true, 当时(0));
    expect(await 回收暂停问题(a, 当时(1))).toBeNull();
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 回收暂停问题(a, 当时(2))).toBe(暂停接收话("甲"));
    expect(暂停接收话("甲")).toContain("回收次数已满，暂停接收");
  });
  it("参与状态表把回收暂停的人读成暂停，且不覆盖手拨的禁止、不写回 P-转-44 那份", async () => {
    const a = await 建人("甲");
    const b = await 建人("乙");
    await setSetting(自动分配不参与key, { [b]: "禁止" });
    await 设(1, null, true, new Date(Date.now() - 日));
    await 记回收(a, "超时", "o1", new Date());
    await 记回收(b, "超时", "o2", new Date());
    const 表 = await 参与状态表();
    expect(表[a]).toBe("暂停");
    expect(表[b]).toBe("禁止");
    expect(JSON.parse((await prisma.setting.findUnique({ where: { key: 自动分配不参与key } }))!.value)).toEqual({ [b]: "禁止" });
  });
  it("M-公海-79 公海自领开关：默认不能领；关了且已暂停才挡；没暂停不挡", async () => {
    const a = await 建人("甲");
    const b = await 建人("乙");
    await 设(1, null, true, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 公海自领问题(a, 当时(2))).toBeNull();
    await 设(1, null, false, 当时(0));
    expect(await 公海自领问题(a, 当时(2))).toContain("回收次数已满");
    expect(await 公海自领问题(b, 当时(2))).toBeNull();
  });
});

describe("T-0880 改上限不翻旧账（E-928 须直属上级确认才恢复）", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); }); // 站内通知只在企业版发
  afterEach(() => { vi.unstubAllEnvs(); });
  it("调低：不当场暂停；下一次被收回按新上限判，次数超过上限也停、也发通知", async () => {
    const a = await 建人("甲");
    await 设(5, null, true, 当时(0));
    for (const i of [1, 2, 3]) await 记回收(a, "超时", `o${i}`, 当时(i));
    await 设(2, null, true, 当时(4));
    expect(await 回收暂停了(a, 当时(4))).toBe(false);
    expect(await prisma.entNotice.count({ where: { userId: a, dedupeKey: { startsWith: "recap-full:" } } })).toBe(0);
    await 记回收(a, "超时", "o4", 当时(5));
    expect(await 回收暂停了(a, 当时(5))).toBe(true);
    expect(await prisma.entNotice.count({ where: { userId: a, dedupeKey: { startsWith: "recap-full:" } } })).toBe(1);
  });
  it("调低超时：之后因沉睡被收回，只看沉睡那一格，不拿旧的超时次数停人", async () => {
    const a = await 建人("甲");
    await 设(5, 5, true, 当时(0));
    for (const i of [1, 2, 3]) await 记回收(a, "超时", `o${i}`, 当时(i));
    await 设(2, 5, true, 当时(4));
    await 记回收(a, "沉睡", "s1", 当时(5));
    expect(await 回收暂停了(a, 当时(5))).toBe(false);
  });
  it("调高、改成不限：已暂停的照停，解除才恢复", async () => {
    const a = await 建人("甲");
    await 设(1, null, true, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    await 设(9, null, true, 当时(2));
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
    await 设(null, null, true, 当时(3));
    expect(await 回收暂停了(a, 当时(3))).toBe(true);
    await 解除回收暂停(a, 当时(4));
    expect(await 回收暂停了(a, 当时(4))).toBe(false);
  });
  it("老数据没记历次：按存着的上限判；之后调高也不放人", async () => {
    const a = await 建人("甲");
    await setSetting("enterprise.recycle_cap", { 超时: 1, 沉睡: null, 能自领公海: false, 启用于: 当时(0).toISOString() });
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 回收暂停了(a, 当时(1))).toBe(true);
    await 设(9, null, true, 当时(2));
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
  });
  const 发过 = (userId: string, 头: string) => prisma.entNotice.count({ where: { userId, dedupeKey: { startsWith: 头 } } });
  it("收回之后才改成不限：按收回那一刻的上限判，已暂停也发「已满」", async () => {
    const a = await 建人("甲");
    await 设(1, null, true, 当时(0));
    await 设(null, null, true, 当时(2));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
    expect(await 发过(a, "recap-full:")).toBe(1);
  });
  // 两次都写进去了才各自往下判通知；先写的那次时刻反而晚，也不能漏
  it.each([["同一刻", 1, 1, 1], ["先写的时刻晚", 2, 2, 1]])("两次收回几乎同时（%s）：「已满」恰好发一条", async (_名, 上限, 先, 后) => {
    const a = await 建人("甲");
    await 设(上限, null, true, 当时(0));
    const 停表 = await import("@/lib/enterprise/stop-clock-settings");
    let 放行 = () => {};
    const 都写完 = new Promise<void>((r) => { 放行 = r; });
    let 先写完 = () => {};
    const 第一次写完 = new Promise<void>((r) => { 先写完 = r; });
    let 几次 = 0;
    const 桩 = vi.spyOn(停表, "同步管理员暂停").mockImplementation(async () => {
      if (++几次 === 1) 先写完(); else 放行();
      await 都写完;
      return 0;
    });
    try {
      const 一 = 记回收(a, "超时", "o1", 当时(先));
      await 第一次写完;
      await Promise.all([一, 记回收(a, "超时", "o2", 当时(后))]);
    } finally { 桩.mockRestore(); }
    expect(几次).toBe(2);
    expect(await 回收暂停了(a, 当时(2))).toBe(true);
    expect(await 发过(a, "recap-full:")).toBe(1);
  });
  it("两人同时存上限：历次两段都在", async () => {
    await 设(9, null, true, 当时(0));
    await Promise.all([设(3, null, true, 当时(1)), 设(5, null, true, 当时(1))]);
    expect((await 读回收上限()).历次.map((x) => x.超时).sort()).toEqual([3, 5, 9]);
  });
  it("「差一次」提醒过后调高上限，再到差一次时重新提醒", async () => {
    const a = await 建人("甲");
    await 设(2, null, true, 当时(0));
    await 记回收(a, "超时", "o1", 当时(1));
    expect(await 发过(a, "recap-near:")).toBe(1);
    await 设(3, null, true, 当时(2));
    await 记回收(a, "超时", "o2", 当时(3));
    expect(await 发过(a, "recap-near:")).toBe(2);
  });
});
