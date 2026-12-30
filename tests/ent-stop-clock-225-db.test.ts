/**
 * 225 停表引擎修正 · 连库用例：开着只走新判断、两个入口同步、接收设置版本、放假日、请假压点亮、管理员暂停、总开关关着不变。
 * 日期全从「今天往后现扫」偏移，不写死日历日期；时钟用注入的 现在。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰, 下一天, 前一天 } from "@/lib/enterprise/cn-workday";
import { 存本人接收, 读本人接收表, 本人不接收名单, 本人不接收问题, 周末开于key, 不接收话 } from "@/lib/enterprise/receive-self";
import { 首条步后 } from "@/lib/enterprise/reply-overdue";
import { getSetting, setSetting } from "@/lib/settings";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 设停表开关, 认停表设置, 存停表设置, 加请假, 改请假, 删请假, 设日例外, 读停表上下文, 读停表版本, 下一步时刻, 能改停表, 真日历 } from "@/lib/enterprise/stop-clock-settings";
import { 走表毫秒, 走表毫秒分段, 到点可执行 } from "@/lib/enterprise/stop-clock-engine";

const 日 = 24 * 3600 * 1000;
const 分 = 60_000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
async function 找日(休息: boolean, 起偏 = 0): Promise<Date> {
  await 刷新公司自定日();
  for (let i = 0; i < 800; i++) {
    const d = new Date(今天零点() + (起偏 + i) * 日);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
async function 找周六(): Promise<string> {
  for (let i = 1; i < 800; i++) {
    const 串 = 北京日(new Date(今天零点() + i * 日));
    if (new Date(`${串}T00:00:00Z`).getUTCDay() === 6 && 真日历().日类型(串) === "周末") return 串; // 要平常周六：落在法定假日里的跳过，不看跑测试那天离哪个假日近
  }
  throw new Error("找不到周六");
}
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 版本数 = (userId: string) => prisma.entReceiveVersion.count({ where: { userId } });
let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; await 写能力开关("receive-calendar", true); invalidateSettingsCache(); /* 这些用例测的是付费档细判断：先开付费开关（分档见 ent-stop-clock-tier-db） */ });
afterEach(() => { 设公司自定日([]); if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("1 开关开着：只走新判断，人员 = 接收表 ∪ 请假表 ∪ 当天例外表", () => {
  it("没拨过开关的人请假：关着照旧能分，开着不给、话里写请假中", async () => {
    const a = await 建人("甲");
    const 工作 = await 找日(false);
    await 加请假(a, 北京日(工作), 北京日(工作));
    expect(await 本人不接收名单(工作)).not.toContain(a);
    await 设停表开关(true, new Date(今天零点()));
    expect(await 本人不接收名单(工作)).toContain(a);
    expect(await 本人不接收问题(a, 工作)).toBe(不接收话("请假中", "甲"));
    expect(await 本人不接收问题(a, 工作)).toMatch(/请假/);
  });
  it("周末关着的人点亮某个休息日：开着能分到；关着仍按旧判断不能分（旧判断不叠加）", async () => {
    const a = await 建人("甲");
    const 休 = await 找日(true);
    await 存本人接收(a, { 接收: true, 周末假日接收: false });
    await 设日例外(a, 北京日(休), true);
    expect(await 本人不接收问题(a, 休)).not.toBeNull();
    expect(await 本人不接收名单(休)).toContain(a);
    await 设停表开关(true, new Date(今天零点()));
    expect(await 本人不接收问题(a, 休)).toBeNull();
    expect(await 本人不接收名单(休)).not.toContain(a);
  });
  it("点灭那天：这天设了不接收；本人关了接收：关了；主动领取仍只拦接收关", async () => {
    const a = await 建人("甲");
    const b = await 建人("乙");
    const 休 = await 找日(true);
    const 工作 = await 找日(false);
    await 设停表开关(true, new Date(今天零点()));
    await 存停表设置(a, { 周末: true, 节假日: true });
    await 设日例外(a, 北京日(休), false);
    expect(await 本人不接收问题(a, 休)).toBe(不接收话("这天设了不接收", "甲"));
    await 存停表设置(b, { 接收: false });
    expect(await 本人不接收问题(b, 工作)).toBe(不接收话("关了", "乙"));
    expect(await 本人不接收问题(a, 休, "主动")).toBeNull();
  });
});

describe("2 两个入口同步", () => {
  it("老入口改合并开关同步写 周末接收 / 节假日接收；新字段不再停在旧值", async () => {
    const a = await 建人("甲");
    await 存停表设置(a, { 周末: true, 节假日: true });
    await 存本人接收(a, { 周末假日接收: false });
    expect(认停表设置((await 读本人接收表())[a])).toMatchObject({ 周末: false, 节假日: false });
    await 存本人接收(a, { 周末假日接收: true });
    expect(认停表设置((await 读本人接收表())[a])).toMatchObject({ 周末: true, 节假日: true });
  });
  it("新入口从全关翻到开也记翻开时刻（注入的现在）；已经是开的再存不改", async () => {
    const a = await 建人("甲");
    await 存本人接收(a, { 周末假日接收: false });
    const T = new Date(今天零点() + 5 * 3600_000);
    await 存停表设置(a, { 周末: true }, T);
    expect(((await getSetting<Record<string, string>>(周末开于key)) ?? {})[a]).toBe(T.toISOString());
    await 存停表设置(a, { 夜间: true }, new Date(T.getTime() + 日));
    expect(((await getSetting<Record<string, string>>(周末开于key)) ?? {})[a]).toBe(T.toISOString());
  });
});

describe("4 接收设置版本：每次改设置同一事务追加一行，引擎按时刻分段", () => {
  it("每个入口各追加一行；没改到东西的不追加", async () => {
    const a = await 建人("甲");
    const 休 = await 找日(true);
    const T = (k: number) => new Date(今天零点() + k * 3600_000);
    const 过1 = 北京日(new Date(T(0).getTime() - 30 * 86400_000)), 过2 = 北京日(new Date(T(0).getTime() - 29 * 86400_000)); // 注入时钟往前推的两天（不写死日历日期）
    await 存停表设置(a, { 夜间: true }, T(1));
    await 加请假(a, 过1, 过2, T(2));
    const 行 = await prisma.entReceiveLeave.findFirstOrThrow({ where: { userId: a } });
    await 改请假(a, 行.id, 过1, 过1, T(3));
    await 设日例外(a, 北京日(休), true, T(4));
    await 存本人接收(a, { 接收: false }, T(5));
    await 删请假(a, 行.id, T(6));
    expect(await 版本数(a)).toBe(7); // 247：这个人原来没有版本，第一次改设置先补一行改前的，所以 6 次改动 = 7 行
    await 改请假(a, "不存在", 过1, 过1, T(7));
    await 删请假(a, "不存在", T(8));
    expect(await 版本数(a)).toBe(7);
    const 末 = JSON.parse((await prisma.entReceiveVersion.findFirstOrThrow({ where: { userId: a }, orderBy: { effectiveAt: "desc" } })).snapshot);
    expect(末.设置.接收).toBe(false);
    expect(末.请假).toEqual([]);
  });
  it("请假 前一天–后两天，当天中午改成只请前一天：09:00–14:00 走 120 分钟，不是只看最新那份的 300", async () => {
    const a = await 建人("甲");
    const X = await 找日(false, 3);
    const 串 = 北京日(X);
    await 加请假(a, 前一天(串), 下一天(下一天(串)), new Date(X.getTime() - 日));
    const 行 = await prisma.entReceiveLeave.findFirstOrThrow({ where: { userId: a } });
    await 改请假(a, 行.id, 前一天(串), 前一天(串), new Date(北京时刻(`${串} 12:00`)));
    const vs = await 读停表版本(a, new Date(北京时刻(`${串} 13:00`)));
    const 九 = 北京时刻(`${串} 09:00`);
    const 十四 = 北京时刻(`${串} 14:00`);
    expect(走表毫秒分段(九, 十四, vs)).toBe(120 * 分);
    expect(走表毫秒(九, 十四, await 读停表上下文(a))).toBe(300 * 分);
    expect(到点可执行(北京时刻(`${串} 11:00`), 80 * 分, vs)).toEqual(北京时刻(`${串} 13:20`));
  });
});

describe("3 每步按上一步时刻现算：早于总开关打开时刻的步照旧", () => {
  it("上一步早于开启时刻 = 旧算法这一步走完（和首条步后一样）；晚于开启时刻 = 引擎（停了接着算）", async () => {
    const 工作 = await 找日(false);
    const 前 = 北京时刻(`${北京日(工作)} 21:50`);
    const c = await 读停表上下文("无此人");
    const 开启晚 = new Date(前.getTime() + 60 * 分);
    const 开启早 = new Date(前.getTime() - 60 * 分);
    expect(下一步时刻(true, 前, 30, c, 开启晚)?.getTime()).toBe(首条步后(前).getTime());
    const 新 = 下一步时刻(true, 前, 30, c, 开启早)!;
    expect(走表毫秒(前, 新, c)).toBe(30 * 分);
    expect(新.getTime()).not.toBe(首条步后(前).getTime());
  });
  it("到点落在夜里（21:30 + 30 = 22:00）：开着返回下一个接收时刻，不是 22:00", async () => {
    const 工作 = await 找日(false);
    const 前 = 北京时刻(`${北京日(工作)} 21:30`);
    const c = await 读停表上下文("无此人");
    // 开启时刻传早于起点的值才真走到引擎（传 null = 还没接管，走旧算法，测不到引擎，247 起如此）
    const 新 = 下一步时刻(true, 前, 30, c, new Date(前.getTime() - 60 * 分))!;
    expect(新.getTime()).toBeGreaterThan(北京时刻(`${北京日(工作)} 22:00`).getTime());
    expect(新.getTime() % (30 * 分)).toBe(0); // 接收时段起点（08:30）
  });
});

describe("7 放假日里的周六日算节假日", () => {
  it("公司自定放假日落在周六：算节假日；平常周六算周末；调休补班的周六算工作日", async () => {
    const 六 = await 找周六();
    expect(真日历().日类型(六)).toBe("周末");
    设公司自定日([{ 日: 六, 类型: "放假", 说明: "x" }]);
    expect(真日历().日类型(六)).toBe("节假日");
    设公司自定日([{ 日: 六, 类型: "补班", 说明: "x" }]);
    expect(真日历().日类型(六)).toBe("工作日");
  });
});

describe("8 例外只许设周末和节假日", () => {
  it("工作日点灭、点亮都拒（点灭给话：关接收新线索）；休息日可以；清除不限", async () => {
    const a = await 建人("甲");
    const 工作 = 北京日(await 找日(false));
    const 休 = 北京日(await 找日(true));
    expect(await 设日例外(a, 工作, false)).toMatch(/关掉「接收新线索」/);
    expect(await 设日例外(a, 工作, true)).not.toBeNull();
    expect(await 设日例外(a, 休, false)).toBeNull();
    expect(await 设日例外(a, 工作, null)).toBeNull();
    expect((await 读停表上下文(a)).日例外).toEqual({ [休]: false });
  });
  it("请假压过点亮：休息日又请假又点亮 = 不接收", async () => {
    const a = await 建人("甲");
    const 休 = await 找日(true);
    await 存停表设置(a, { 周末: true, 节假日: true });
    await 设日例外(a, 北京日(休), true);
    await 加请假(a, 北京日(休), 北京日(休));
    await 设停表开关(true, new Date(今天零点()));
    expect(await 本人不接收问题(a, 休)).toMatch(/请假/);
  });
});

describe("10 管理员暂停 = 关；本人关接收 = 停表", () => {
  it("管理员暂停：从暂停那一刻起停表，之前照走；本人关了接收：设置.接收 = false", async () => {
    const a = await 建人("甲");
    const 工作 = await 找日(false);
    const 串 = 北京日(工作);
    await setSetting(规则["线索分配"].key, true);
    await setSetting(自动分配不参与key, { [a]: "暂停" });
    const 现在 = 北京时刻(`${串} 12:00`);
    const vs = await 读停表版本(a, 现在);
    expect(走表毫秒分段(北京时刻(`${串} 09:00`), 北京时刻(`${串} 15:00`), vs)).toBe(3 * 60 * 分); // 9–12 点走，12 点以后停
    const b = await 建人("乙");
    await 存停表设置(b, { 接收: false });
    expect((await 读停表版本(b, 现在)).at(-1)!.上下文.设置.接收).toBe(false);
  });
  it("夜里照常的入口：选项把每个版本标上夜里照常", async () => {
    const a = await 建人("甲");
    const 工作 = await 找日(false);
    const vs = await 读停表版本(a, 工作, { 夜里照常: true });
    expect(vs.every((v) => v.上下文.夜里照常 === true)).toBe(true);
    expect(走表毫秒分段(北京时刻(`${北京日(工作)} 21:50`), 北京时刻(`${北京日(工作)} 22:20`), vs)).toBe(30 * 分);
  });
});

describe("11 只许本人改自己的；12 不能分的原因", () => {
  it("系统管理员也不能改别人的", () => {
    expect(能改停表("a", "a")).toBe(true);
    expect(能改停表("b", "a")).toBe(false);
  });
  it("话：请假中、这天设了不接收", () => {
    expect(不接收话("请假中", "甲")).toContain("请假中");
    expect(不接收话("这天设了不接收", "甲")).toContain("不接收");
  });
});

describe("总开关关着和主干一样", () => {
  it("关着：请假、点灭、点亮都不影响分配；名单只看旧口径（周末假日接收关 + 休息日）；有没有开启时刻都一样", async () => {
    const [a, b, c] = [await 建人("甲"), await 建人("乙"), await 建人("丙")];
    const 休 = await 找日(true);
    const 工作 = await 找日(false);
    await 存本人接收(a, { 接收: true, 周末假日接收: false });
    await 存本人接收(b, { 接收: false });
    await 加请假(c, 北京日(工作), 北京日(休));
    await 设日例外(a, 北京日(休), true);
    expect((await 本人不接收名单(休)).sort()).toEqual([a, b].sort());
    expect((await 本人不接收名单(工作)).sort()).toEqual([b]);
    expect(await 本人不接收问题(c, 工作)).toBeNull();
    expect(await 本人不接收问题(a, 休)).toBe(不接收话("周末假日", "甲"));
    expect(await 本人不接收问题(b, 工作)).toBe(不接收话("关了", "乙"));
  });
  it("关着：下一步时刻 随机 200 组都等于首条步后，不管开启时刻是什么", async () => {
    const 基 = (await 找日(false)).getTime();
    let 种 = 225;
    const 随 = () => ((种 = (种 * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const c = await 读停表上下文("无此人");
    for (let i = 0; i < 200; i++) {
      const 前 = new Date(基 + Math.floor(随() * 300 * 24 * 60) * 分);
      const S = 随() < 0.5 ? null : new Date(基 + Math.floor(随() * 300 * 24 * 60) * 分);
      expect(下一步时刻(false, 前, 30, c, S)?.getTime()).toBe(首条步后(前).getTime());
    }
  });
});
