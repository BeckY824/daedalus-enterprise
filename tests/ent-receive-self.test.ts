/**
 * E-1141 / T-0222 接收设置首批·本人开关（lib/enterprise/receive-self.ts + recycle-cap 的接收闸）。
 * 时钟全部注入：工作日 / 休息日都按公司日历从今天往后现扫出来，不写死任何日期；期望值跟着输入走。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import {
  存本人接收, 读本人接收, 读本人接收表, 本人不接收问题, 本人自领问题, 本人不接收名单, 此刻不接收, 默认本人接收, 不接收话,
} from "@/lib/enterprise/receive-self";
import { 存回收上限, 记回收, 回收暂停问题, 公海自领问题, 暂停接收话, 月起点 } from "@/lib/enterprise/recycle-cap";

const 日 = 24 * 3600 * 1000;
/** 从今天往后数第一个工作日 / 休息日（按公司日历，含调休、公司自定日）；只用来取「一个这样的日子」 */
async function 找日(休息: boolean): Promise<Date> {
  await 刷新公司自定日();
  const 起 = Date.now();
  for (let i = 0; i < 800; i++) {
    const d = new Date(起 + i * 日);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}

let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("默认值与纯判定", () => {
  it("默认：接收开、周末假日接收开（E-1240 12-12）", () => {
    expect(默认本人接收).toEqual({ 接收: true, 周末假日接收: true });
    expect(此刻不接收(默认本人接收, false)).toBeNull();
    expect(此刻不接收(默认本人接收, true)).toBeNull();
    expect(此刻不接收({ 接收: true, 周末假日接收: false }, true)).toBe("周末假日");
    expect(此刻不接收({ 接收: true, 周末假日接收: true }, true)).toBeNull();
    expect(此刻不接收({ 接收: false, 周末假日接收: true }, false)).toBe("关了");
  });
});

describe("接收闸（分配 / 转让 / 交接）", () => {
  it("没存过：工作日、休息日都能接（新成员默认开）；本人显式关了周末假日，休息日拦（话里点名）", async () => {
    const a = await 建人("甲");
    expect(await 本人不接收问题(a, await 找日(false))).toBeNull();
    expect(await 本人不接收问题(a, await 找日(true))).toBeNull();
    await 存本人接收(a, { 周末假日接收: false });
    expect(await 本人不接收问题(a, await 找日(false))).toBeNull();
    expect(await 本人不接收问题(a, await 找日(true))).toBe(不接收话("周末假日", "甲"));
  });
  it("本人关了：工作日也拦；开周末假日接收不能救「关了」；翻回开立刻能接", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    const 休 = await 找日(true);
    await 存本人接收(a, { 接收: false });
    expect(await 本人不接收问题(a, 工)).toBe(不接收话("关了", "甲"));
    await 存本人接收(a, { 周末假日接收: true });
    expect(await 本人不接收问题(a, 休)).toBe(不接收话("关了", "甲"));
    await 存本人接收(a, { 接收: true });
    expect(await 本人不接收问题(a, 工)).toBeNull();
    expect(await 本人不接收问题(a, 休)).toBeNull(); // 周末假日接收开着
  });
  it("管理员暂停优先：暂停了，本人开着 / 关着都回暂停那句；本人开关不能解除暂停，管理员暂停也不改本人的开关", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(月起点(工).getTime() + 1000));
    await 记回收(a, "超时", "o1", new Date(月起点(工).getTime() + 2000));
    // 注入的「现在」同一月内、晚于记回收那刻
    const 现在 = new Date(Math.max(工.getTime(), 月起点(工).getTime() + 3000));
    expect(await 回收暂停问题(a, 现在)).toBe(暂停接收话("甲"));
    await 存本人接收(a, { 接收: false });
    expect(await 回收暂停问题(a, 现在)).toBe(暂停接收话("甲"));
    expect(await 读本人接收(a)).toEqual({ 接收: false, 周末假日接收: true });
  });
  it("没有暂停时，回收暂停问题 = 本人开关那句", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: false });
    expect(await 回收暂停问题(a, await 找日(false))).toBe(不接收话("关了", "甲"));
  });
  it("团队版（没开企业版）：不管开关怎么存都不拦", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: false });
    delete process.env.CRM_ENTERPRISE;
    expect(await 本人不接收问题(a, await 找日(true))).toBeNull();
    expect(await 本人不接收名单(await 找日(true))).toEqual([]);
  });
});

// M-公海-81（本人接收关着，公海自领拦；放开「暂停期间能自领」也拦）
describe("本人自领公海", () => {
  it("本人关了：设置里放开「暂停期间能自领」也拦；开着且工作日能领", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    await 存回收上限({ 超时: null, 沉睡: null, 能自领公海: true }, 工);
    expect(await 公海自领问题(a, 工)).toBeNull();
    await 存本人接收(a, { 接收: false });
    expect(await 公海自领问题(a, 工)).toBe(await 本人自领问题(a, 工));
    expect(await 公海自领问题(a, 工)).toContain("接收设置");
  });
  it("休息日本人自领不拦（主动）；接收 = 关时休息日 / 工作日自领都拦", async () => {
    const a = await 建人("甲");
    const 休 = await 找日(true);
    const 工 = await 找日(false);
    expect(await 公海自领问题(a, 休)).toBeNull();
    await 存本人接收(a, { 接收: false });
    expect(await 公海自领问题(a, 休)).toContain("接收设置");
    expect(await 公海自领问题(a, 工)).toContain("接收设置");
  });
  it("管理员暂停且没放开自领：回暂停那句（优先于本人）", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    const 底 = new Date(月起点(工).getTime());
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(底.getTime() + 1000));
    await 记回收(a, "超时", "o1", new Date(底.getTime() + 2000));
    await 存本人接收(a, { 接收: false });
    const 现在 = new Date(Math.max(工.getTime(), 底.getTime() + 3000));
    expect(await 公海自领问题(a, 现在)).toContain("回收次数已满");
  });
});

describe("自动分配挑人（不参与名单的来源）", () => {
  it("工作日：只有显式关了接收的；休息日：再加上显式关了周末假日接收的；没存过的、开着的都不在", async () => {
    const [甲, 乙, 丙, 丁] = [await 建人("甲"), await 建人("乙"), await 建人("丙"), await 建人("丁")];
    await 存本人接收(甲, { 接收: false });
    await 存本人接收(乙, { 周末假日接收: true });
    await 存本人接收(丁, { 周末假日接收: false });
    expect(丙).toBeTruthy(); // 丙没存过
    expect(await 本人不接收名单(await 找日(false))).toEqual([甲]);
    expect((await 本人不接收名单(await 找日(true))).sort()).toEqual([甲, 丁].sort());
  });
});

describe("存取与并发", () => {
  it("只动自己那一格；存回和默认一样也显式留着格（不再删格，关掉的不会被默认还原）", async () => {
    const [甲, 乙] = [await 建人("甲"), await 建人("乙")];
    await 存本人接收(甲, { 接收: false });
    await 存本人接收(乙, { 周末假日接收: false });
    expect(Object.keys(await 读本人接收表()).sort()).toEqual([甲, 乙].sort());
    await 存本人接收(甲, { 接收: true });
    expect(Object.keys(await 读本人接收表()).sort()).toEqual([甲, 乙].sort());
    expect(await 读本人接收(甲)).toEqual(默认本人接收);
    expect(await 读本人接收(乙)).toEqual({ 接收: true, 周末假日接收: false });
  });
  it("显式关了周末假日接收：不被默认还原；再存别的开关也不动它", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 周末假日接收: false });
    await 存本人接收(a, { 接收: true });
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: false });
    expect(await 本人不接收问题(a, await 找日(true))).toBe(不接收话("周末假日", "甲"));
  });
  it("不同人同时存，互不覆盖", async () => {
    const ids = await Promise.all(["甲", "乙", "丙", "丁"].map(建人));
    await Promise.all(ids.map((id) => 存本人接收(id, { 接收: false })));
    expect(Object.keys(await 读本人接收表()).sort()).toEqual([...ids].sort());
  });
  it("坏数据当默认", async () => {
    const a = await 建人("甲");
    await prisma.setting.create({ data: { key: "enterprise.receive_self", value: "{{坏" } });
    expect(await 读本人接收(a)).toEqual(默认本人接收);
  });
});

describe("接收方式：被动 / 主动 / 管理员交接（休息日只拦被动）", () => {
  it("休息日：被动（他人分配、转让、自动分配）拦；主动（自领、确认交接、转给自己）和管理员离职交接不拦", async () => {
    const a = await 建人("甲");
    const 休 = await 找日(true);
    await 存本人接收(a, { 周末假日接收: false });
    expect(await 回收暂停问题(a, 休)).toBe(不接收话("周末假日", "甲"));
    expect(await 回收暂停问题(a, 休, "被动")).toBe(不接收话("周末假日", "甲"));
    expect(await 回收暂停问题(a, 休, "主动")).toBeNull();
    expect(await 回收暂停问题(a, 休, "管理员交接")).toBeNull();
    await 存本人接收(a, { 周末假日接收: false });
    expect(await 本人不接收名单(休)).toContain(a); // 自动分配挑人：关了周末假日接收的人，休息日留待分配
  });
  it("接收 = 关：三种方式都拦（休息日、工作日都一样）", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 接收: false });
    for (const d of [await 找日(true), await 找日(false)])
      for (const 方式 of ["被动", "主动", "管理员交接"] as const)
        expect(await 回收暂停问题(a, d, 方式)).toBe(不接收话("关了", "甲"));
  });
  it("工作日：被动 / 主动 / 管理员交接都能接", async () => {
    const a = await 建人("甲");
    const 工 = await 找日(false);
    for (const 方式 of ["被动", "主动", "管理员交接"] as const) expect(await 回收暂停问题(a, 工, 方式)).toBeNull();
  });
});
