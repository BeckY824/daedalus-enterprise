/**
 * T-0426 非工作时段审后：夜间 / 休息日轮次跨月接着轮（不再每月 1 日清零）。
 * 额度、白天轮次仍按月；夜间 / 休息日只看「每人最近一次算数的非日常分到的时刻」，不限月份（assign-eta 本月分配行 的跨月末行）。
 * 时钟全注入：夜里的时刻按公司日历现扫，月份由它往后推 40 天一格得出，不写死日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 挑接手人, 月份, 排序数, 不设配额key, 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 本月夜间条数们, 读挑人底子, 本月分配行, 估算轮到 } from "@/lib/enterprise/assign-eta";
import { 设免打扰 } from "@/lib/enterprise/cn-workday";
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 读组织 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 线部门key } from "@/lib/enterprise/assign-line";
import { 找日 } from "./offhours-clock";

const 日 = 24 * 3600 * 1000;
afterEach(() => { 设免打扰(null); });

let ids: string[] = [];
let 夜里: Date;
beforeEach(async () => {
  await resetDb();
  夜里 = await 找日(true, "23:00");
  设接收时钟(() => 夜里);
  ids = [];
  const 部 = (await prisma.entDept.create({ data: { name: "内贸部" } })).id;
  for (let i = 1; i <= 10; i++) {
    const u = await prisma.user.create({ data: { email: `m${i}@x`, name: `人${i}`, title: "", role: "SALES", password: "x", createdAt: new Date(夜里.getTime() - (100 - i) * 日) } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", deptId: 部, line: "内贸" } });
    ids.push(u.id);
  }
  await setSetting(线部门key, { 内贸: [部], 外贸: [] });
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, {});
  for (const k of [规则.按组织看客户.key, 规则.线索分配.key]) await setSetting(k, true);
});

/** 某一格（第 k 个月）的某一刻：夜里 + k×40 天，月份跟着算 */
const 格 = (k: number, 秒 = 0) => ({ at: new Date(夜里.getTime() + k * 40 * 日 + 秒 * 1000), 月: 月份(new Date(夜里.getTime() + k * 40 * 日)) });
const 记 = (userId: string, k: number, 秒: number, slot: string, counted = true) =>
  prisma.entLeadAssign.create({ data: { toUserId: userId, byUserId: userId, month: 格(k).月, slot, counted, createdAt: 格(k, 秒).at } });
/** 夜里分一条：用真的 读挑人底子（含事务外那一路的跨月行）挑人并记一行 */
async function 夜里分(k: number, 秒: number): Promise<string> {
  const 底 = await 读挑人底子(ids, 格(k).月);
  const 谁 = 挑接手人(底.排位(), new Set(), true, true)!;
  await 记(谁, k, 秒, "夜间");
  return 谁;
}

describe("夜间 / 休息日轮次跨月接着轮", () => {
  it("上月末夜里给了甲，本月初夜里先给没分到过的乙，不因月初清零又从甲算起", async () => {
    await 记(ids[0], 0, 1, "夜间");
    const 本月 = 格(1).月;
    expect(本月).not.toBe(格(0).月);
    const 底 = await 读挑人底子(ids, 本月);
    const 甲 = 底.排位().find((c) => c.userId === ids[0])!;
    expect(甲.已分).toBe(0); // 条数仍按月：上月那条不进本月已分
    expect(甲.非日常).toBe(0);
    expect(甲.非日常末).toBe(格(0, 1).at.getTime()); // 但「最近一次非日常」不限月份
    expect(挑接手人(底.排位(), new Set(), true, true)).toBe(ids[1]);
  });

  it("10 人连跑 3 个月、每月夜间 6 条：任两人夜里总条数差 ≤ 1（旧：每月都从头起，前 6 人每月多拿）", async () => {
    const 得: string[] = [];
    for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) 得.push(await 夜里分(k, i + 1));
    const 数 = ids.map((id) => 得.filter((x) => x === id).length);
    expect(Math.max(...数) - Math.min(...数)).toBeLessThanOrEqual(1);
    expect(数.reduce((a, b) => a + b, 0)).toBe(18);
    // 每个月内：条数按月算——第 3 个月的本月已分只有那个月自己的条数
    const 底 = await 读挑人底子(ids, 格(2).月);
    expect(底.排位().reduce((s, c) => s + c.已分, 0)).toBe(6);
  });

  it("白天轮次仍按月：上月的日常条数不进本月，也不被跨月行带进来", async () => {
    for (let i = 0; i < 3; i++) await 记(ids[0], 0, i + 1, "日常");
    await 记(ids[1], 0, 9, "夜间");
    const 底 = await 读挑人底子(ids, 格(1).月);
    expect(底.排位().map(排序数)).toEqual(Array(10).fill(0));
    expect(底.排位().find((c) => c.userId === ids[0])!.非日常末).toBeUndefined(); // 只有日常，没有非日常末
  });

  it("补发行（counted=false）不进跨月最近一次；事务里重读（传 tx）同样带跨月行", async () => {
    await 记(ids[2], 0, 1, "夜间", false);
    await 记(ids[3], 0, 2, "夜间");
    const 行们 = await 本月分配行(ids, 格(1).月);
    expect(行们.filter((r) => r.跨月末).map((r) => r.toUserId)).toEqual([ids[3]]);
    await prisma.$transaction(async (tx) => {
      const 事务内 = await 本月分配行(ids, 格(1).月, tx);
      expect(事务内.filter((r) => r.跨月末).map((r) => r.toUserId)).toEqual([ids[3]]);
    });
  });

  it("设置页「其中夜间、休息日 N」：只数本月、算数的非日常条数", async () => {
    await 记(ids[0], 1, 1, "夜间"); await 记(ids[0], 1, 2, "休息日"); await 记(ids[0], 1, 3, "日常"); await 记(ids[0], 1, 4, "夜间", false); await 记(ids[0], 0, 5, "夜间");
    expect([...(await 本月夜间条数们(ids, 格(1).月))]).toEqual([[ids[0], 2]]);
  });

  it("首页估算：夜间 / 休息日时带「非日常」标记，白天不带", async () => {
    await 记(ids[0], 0, 1, "日常");
    const 夜 = (await 估算轮到(await 读组织())).get(ids[1]);
    expect(夜 && 夜 !== "暂无法估算" && 夜.非日常).toBe(true);
    设接收时钟(() => 夜里); // 白天另测：免打扰关 = 夜里算白天
    设免打扰(undefined, false);
    const 白 = (await 估算轮到(await 读组织())).get(ids[1]);
    expect(白 && 白 !== "暂无法估算" && 白.非日常).toBeUndefined();
  });
});
