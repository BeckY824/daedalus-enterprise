/**
 * 渠道页两个转化率不算系统补建的（T-1521）：
 * - 列表、总览卡、主渠道合并，四个时段同一个数；「全部」再和 X³、数据页按人一致；
 * - 总线索、商机、订单的个数照数补建；
 * - 线索→商机的分母换不换成有效线索，「判够一半」两边都不算补建；
 * - 低效预警：不算补建的线索满 30 条才看，有效率、转化率同一条门槛，有效率（含全员平均）也不算补建。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读渠道分期统计 } from "@/packs/channels/lib/channel-stats-db";
import { 读看板底数 } from "@/packs/channels/lib/channel-dash-db";
import { 算看板, 按主渠道算看板 } from "@/packs/channels/lib/channel-dash";
import { type 主渠道行 } from "@/lib/enterprise/channel-main-core";
import { 按主渠道汇总 } from "@/packs/channels/lib/channel-main-sum";
import { 按人三率 } from "@/lib/enterprise/response-rates";
import { runQuery } from "@/lib/agent/report-run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 补建创建人 } from "@/lib/project-core/system-created";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

// 时钟：取 100 天前那个季度的第二个月 15 日当「今天」，本月、季初那个月、更早三段一定分得开
const [年, 月] = 北京日期(-100).split("-").map(Number);
const 季初月 = Math.floor((月 - 1) / 3) * 3 + 1;
const 日 = (m: number, d: number) => `${年}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const 今 = 北京时刻(`${日(季初月 + 1, 15)} 12:00`);
const 时刻 = {
  本月: 北京时刻(`${日(季初月 + 1, 5)} 12:00`),
  季初: 北京时刻(`${日(季初月, 10)} 12:00`),
  更早: new Date(北京时刻(日(季初月, 1)).getTime() - 40 * 86_400_000),
};
const 区间 = { from: 北京时刻(日(季初月, 1)), to: new Date(北京时刻(日(季初月 + 1, 1)).getTime() - 1) };

type 渠 = { id: string; name: string; platform: string; mainId: string; active: boolean; createdAt: Date; endDate: null; attr: null; channelOwnerName: string; ownerId: string; customerId: string };
let 主: 主渠道行;
let 序 = 0;

async function 建渠道(名: string): Promise<渠> {
  const ownerId = (await prisma.user.create({ data: { email: 名, name: 名, title: "", role: "ADMIN", password: "x" } })).id;
  const c = await prisma.channel.create({ data: { name: `测试主渠道|${名}`, platform: "测试主渠道", mainId: 主.id, channelOwnerId: ownerId } });
  const customerId = (await prisma.customer.create({ data: { name: `客户${名}`, phone: `1391234${String(++序).padStart(4, "0")}`, salesOwnerId: ownerId, channelId: c.id } })).id;
  return { id: c.id, name: c.name, platform: "测试主渠道", mainId: 主.id, active: true, createdAt: 时刻.更早, endDate: null, attr: null, channelOwnerName: 名, ownerId, customerId };
}

/** 建 n 个项目：停在某个阶段，前面每一步的节点记录和创建落在同一刻 */
async function 建项目(c: 渠, n: number, phase: "线索" | "商机" | "订单", o: { at?: Date; 转于?: Date; 补建?: boolean; 判定?: "有效线索" | "无效线索" } = {}) {
  const at = o.at ?? 时刻.本月;
  const 路 = (["线索", "商机", "订单"] as const).slice(0, ["线索", "商机", "订单"].indexOf(phase) + 1);
  for (let i = 0; i < n; i++) {
    await prisma.project.create({
      data: {
        name: `项目${++序}`, customerId: c.customerId, ownerId: c.ownerId, creatorId: o.补建 ? 补建创建人 : c.ownerId,
        phase, node: phase === "线索" ? "潜客培育" : phase === "商机" ? "明确需求" : "生产备货", currency: "CNY", createdAt: at,
        logs: { create: 路.map((to, k) => ({ userId: c.ownerId, kind: "node", fromPhase: k ? 路[k - 1] : null, toPhase: to, toNode: to, at: k ? o.转于 ?? at : at })) },
        ...(o.判定 ? { entLeadVerify: { create: { verdict: o.判定 } } } : {}),
      },
    });
  }
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  const m = await prisma.entChannelMain.create({ data: { name: "测试主渠道" } });
  主 = { id: m.id, name: m.name, active: true } as 主渠道行;
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

type 率 = [number, number];
type 数 = { 线索: number; 商机: number; 订单: number };
type 档名 = "全部" | "本月" | "本季" | "自定义";
// 子渠道一的 线索→商机、商机→订单；主渠道 = 子渠道一 + 子渠道二（本月真线索 1、真商机 1）
const 期望: Record<档名, { 子: [率, 率]; 主: [率, 率]; 子数: 数 }> = {
  全部: { 子: [[7, 15], [4, 7]], 主: [[8, 17], [4, 8]], 子数: { 线索: 24, 商机: 11, 订单: 7 } },
  本月: { 子: [[3, 6], [1, 3]], 主: [[4, 8], [1, 4]], 子数: { 线索: 6, 商机: 5, 订单: 3 } },
  本季: { 子: [[6, 10], [3, 6]], 主: [[7, 12], [3, 7]], 子数: { 线索: 10, 商机: 9, 订单: 5 } },
  自定义: { 子: [[3, 4], [2, 3]], 主: [[3, 4], [2, 3]], 子数: { 线索: 4, 商机: 4, 订单: 2 } },
};

describe("两个转化率不算补建：各处同一个数", () => {
  it.each(Object.keys(期望) as 档名[])("%s", async (档) => {
    const 一 = await 建渠道("甲");
    const 二 = await 建渠道("乙");
    // 各段条数：线索 / 商机 / 订单
    for (const [at, 真, 补] of [
      [时刻.本月, [3, 2, 1], [2, 0, 2]],
      [时刻.季初, [1, 1, 2], [0, 1, 0]],
      [时刻.更早, [4, 0, 1], [3, 0, 1]],
    ] as const) {
      for (const [i, phase] of (["线索", "商机", "订单"] as const).entries()) {
        await 建项目(一, 真[i], phase, { at });
        await 建项目(一, 补[i], phase, { at, 补建: true });
      }
    }
    await 建项目(二, 1, "线索");
    await 建项目(二, 1, "商机");

    const 渠道们 = [一, 二];
    const ids = 渠道们.map((c) => c.id);
    const e = 期望[档];
    const 比 = ([a, b]: 率) => ({ 分子: a, 分母: b, 比例: a / b });

    // 列表（抽屉直接用这一行的 统计）
    const 统 = (await 读渠道分期统计(渠道们, 今, 区间))[档]!;
    expect(统[一.id].线索转商机).toEqual(比(e.子[0]));
    expect(统[一.id].商机转订单).toEqual(比(e.子[1]));
    const [并] = 按主渠道汇总(渠道们.map((c) => ({ ...c, 统计: 统[c.id] })), [主]);
    expect(并.统计.线索转商机).toEqual(比(e.主[0]));
    expect(并.统计.商机转订单).toEqual(比(e.主[1]));

    // 总览卡
    const 底 = await 读看板底数(ids, 今, 区间);
    const 子卡 = 算看板([一], 底[档]!, false);
    expect(子卡.转商机.比例).toBeCloseTo(e.子[0][0] / e.子[0][1], 10);
    expect(子卡.转订单).toBeCloseTo(e.子[1][0] / e.子[1][1], 10);
    // 个数照数补建
    expect({ 线索: 子卡.线索, 商机: 子卡.商机, 订单: 子卡.订单 }).toEqual(e.子数);
    const 主看 = 按主渠道算看板(渠道们, 底, [主]);
    const 主卡 = 算看板(主看.渠道们, 主看.底数[档]!, false);
    expect(主卡.转商机.比例).toBeCloseTo(e.主[0][0] / e.主[0][1], 10);
    expect(主卡.转订单).toBeCloseTo(e.主[1][0] / e.主[1][1], 10);

    if (档 !== "全部") return;
    // X³、数据页按人：一个渠道只归一人，逐个对上
    const x3 = await runQuery({ metric: "lead_conversion", groupBy: "sales", from: null, to: null }, DEFAULT_BUSINESS);
    const 人 = await 按人三率([一.ownerId, 二.ownerId], { from: new Date(0), to: 今, 现在: 今 });
    for (const c of 渠道们) {
      const { 分子, 分母 } = 统[c.id].线索转商机;
      expect(x3.find((r) => r.label === c.channelOwnerName)?.note).toBe(`${分子}/${分母}`);
      expect(人.get(c.ownerId)!.转化).toEqual({ 分子, 分母 });
    }
  });
});

describe("线索→商机判够一半：线索、已判定两边都不算补建", () => {
  // 40 条真线索里 10 条到商机；另有 60 条补建都判有效
  const 看 = async (们: 渠[]) => {
    const 底 = await 读看板底数(们.map((c) => c.id), 今);
    const 主看 = 按主渠道算看板(们, 底, [主]);
    return { 子: 算看板(们, 底.全部, false), 主: 算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部) };
  };
  const 二五 = { 比例: 10 / 40, 分母: "总线索" };

  it.each([["只判了 2 条有效", 2], ["一条没判", 0]] as const)("真线索%s：10/40，分母总线索，和列表一致", async (_名, 判) => {
    const c = await 建渠道("甲");
    await 建项目(c, 60, "线索", { 补建: true, 判定: "有效线索" });
    await 建项目(c, 判, "线索", { 判定: "有效线索" });
    await 建项目(c, 30 - 判, "线索");
    await 建项目(c, 10, "商机");
    const { 子, 主: 并 } = await 看([c]);
    expect(子.转商机).toEqual(二五);
    expect(并.转商机).toEqual(二五);
    // 卡片上的个数、有效率照数补建
    expect({ 线索: 子.线索, 已判定: 子.已判定, 有效: 子.有效, 有效率: 子.有效率 }).toEqual({ 线索: 100, 已判定: 60 + 判, 有效: 60 + 判, 有效率: 1 });
    expect((await 读渠道分期统计([c], 今)).全部[c.id].线索转商机).toEqual({ 分子: 10, 分母: 40, 比例: 10 / 40 });
  });

  it.each([["只判了 2 条有效", 2], ["一条没判", 0]] as const)("补建和真线索拆在两个子渠道、真线索%s：按主渠道合并也是 10/40", async (_名, 判) => {
    const a = await 建渠道("甲");
    const b = await 建渠道("乙");
    await 建项目(a, 60, "线索", { 补建: true, 判定: "有效线索" });
    await 建项目(b, 判, "线索", { 判定: "有效线索" });
    await 建项目(b, 30 - 判, "线索");
    await 建项目(b, 10, "商机");
    const { 子, 主: 并 } = await 看([a, b]);
    expect(子.转商机).toEqual(二五);
    expect(并.转商机).toEqual(二五);
  });

  it("真线索判够一半：分母照旧换成有效线索", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 60, "线索", { 补建: true });
    await 建项目(c, 10, "线索", { 判定: "有效线索" });
    await 建项目(c, 10, "商机", { 判定: "有效线索" });
    await 建项目(c, 20, "线索");
    const { 子, 主: 并 } = await 看([c]);
    expect(子.转商机).toEqual({ 比例: 10 / 20, 分母: "有效线索" });
    expect(并.转商机).toEqual({ 比例: 10 / 20, 分母: "有效线索" });
  });

  it("全是补建、没有真线索：按总线索，算不出写空", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 5, "线索", { 补建: true, 判定: "有效线索" });
    expect((await 看([c])).子.转商机).toEqual({ 比例: null, 分母: "总线索" });
  });
});

describe("低效预警：不算补建的线索满 30 条才看", () => {
  let 好: 渠;
  // 另放一个判过有效、有转化的渠道，全员有效率、转化率才大于 0
  beforeEach(async () => {
    好 = await 建渠道("好");
    await 建项目(好, 10, "商机", { 判定: "有效线索" });
    await 建项目(好, 20, "商机"); // 判过的不到一半，看板转化仍按总线索算（判够一半会改用有效线索做分母）
  });

  const 预警 = async (们: 渠[]) => {
    const 全 = [好, ...们];
    const 底 = await 读看板底数(全.map((c) => c.id), 今);
    const 主看 = 按主渠道算看板(全, 底, [主]);
    return {
      子: 算看板(全, 底.全部, false).预警.map((w) => ({ name: w.name, 项: w.项 })),
      主: 算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部).预警,
    };
  };

  it("35 条全是补建且判无效：不报", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 35, "线索", { 补建: true, 判定: "无效线索" });
    expect((await 预警([c])).子).toEqual([]);
  });

  it("40 条补建加 1 条没转的真线索：不报", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 40, "线索", { 补建: true });
    await 建项目(c, 1, "线索");
    expect((await 预警([c])).子).toEqual([]);
  });

  it("40 条补建加 1 条真的，都判无效：有效率低也不报", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 40, "线索", { 补建: true, 判定: "无效线索" });
    await 建项目(c, 1, "线索", { 判定: "无效线索" });
    expect((await 预警([c])).子).toEqual([]);
  });

  it("29 条真的加 40 条补建：不报", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 40, "线索", { 补建: true });
    await 建项目(c, 29, "线索");
    expect((await 预警([c])).子).toEqual([]);
  });

  it("30 条真线索都没转：照旧报转化 0%", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 30, "线索");
    expect((await 预警([c])).子).toEqual([{ name: c.name, 项: [{ 指标: "转化", 值: "0%" }] }]);
  });

  it("60 条补建判过、30 条真线索没判没转：照旧报转化 0%", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 60, "线索", { 补建: true, 判定: "有效线索" });
    await 建项目(c, 30, "线索");
    expect((await 预警([c])).子).toEqual([{ name: c.name, 项: [{ 指标: "转化", 值: "0%" }] }]);
  });

  it("30 条真线索全有效、10 条到商机，60 条补建全判无效：不报有效率低", async () => {
    const c = await 建渠道("甲");
    const 对照 = await 建渠道("对照");
    await 建项目(c, 60, "线索", { 补建: true, 判定: "无效线索" });
    await 建项目(c, 20, "线索", { 判定: "有效线索" });
    await 建项目(c, 10, "商机", { 判定: "有效线索" });
    await 建项目(对照, 110, "线索", { 判定: "有效线索" });
    await 建项目(对照, 40, "商机", { 判定: "有效线索" });
    expect((await 预警([c, 对照])).子).toEqual([]);
  });

  it("全员平均的有效率也不算补建：别的渠道 60 条补建判无效，真线索有效率低的照样报", async () => {
    const c = await 建渠道("甲");
    const 补 = await 建渠道("乙");
    await 建项目(c, 5, "商机", { 判定: "有效线索" });
    await 建项目(c, 5, "商机", { 判定: "无效线索" });
    await 建项目(c, 20, "线索", { 判定: "无效线索" });
    await 建项目(补, 60, "线索", { 补建: true, 判定: "无效线索" });
    // 不算补建：甲 5/30，全员 15/40，不到一半；算上补建全员只有 15/100，就漏报
    expect((await 预警([c, 补])).子).toEqual([{ name: c.name, 项: [{ 指标: "有效率", 值: "低" }] }]);
  });

  it("补建和真线索分在两个子渠道：按主渠道并起来也不因补建够数", async () => {
    const a = await 建渠道("甲");
    const b = await 建渠道("乙");
    await 建项目(a, 40, "线索", { 补建: true });
    await 建项目(b, 1, "线索");
    // 只看这两个子渠道并成的主渠道
    const 底 = await 读看板底数([a.id, b.id], 今);
    const 主看 = 按主渠道算看板([a, b], 底, [主]);
    expect(算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部).预警).toEqual([]);
  });
});

describe("线索→商机的分子只数分母里那批线索（T-1533）", () => {
  const 看 = async (c: 渠, 档: "全部" | "本月") => {
    const 底 = await 读看板底数([c.id], 今);
    const 主看 = 按主渠道算看板([c], 底, [主]);
    const 列表 = (await 读渠道分期统计([c], 今))[档]![c.id].线索转商机;
    return { 子: 算看板([c], 底[档], false), 主: 算看板(主看.渠道们, 主看.底数[档], false, 主看.预警底数[档]), 列表 };
  };

  it("分母换成有效线索：没判过、判过无效、补建的到了商机都不进分子", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 1, "商机", { 判定: "有效线索" });
    await 建项目(c, 2, "线索", { 判定: "有效线索" });
    await 建项目(c, 1, "商机", { 判定: "无效线索" });
    await 建项目(c, 2, "线索", { 判定: "无效线索" });
    await 建项目(c, 5, "商机");
    await 建项目(c, 2, "商机", { 补建: true, 判定: "有效线索" });
    const { 子, 主: 并, 列表 } = await 看(c, "全部");
    expect(子.转商机).toEqual({ 比例: 1 / 3, 分母: "有效线索" });
    expect(并.转商机).toEqual({ 比例: 1 / 3, 分母: "有效线索" });
    // 列表、抽屉、X³ 的分母一直是从线索起步的全部
    expect(列表).toMatchObject({ 分子: 7, 分母: 11 });
  });

  it("分母是总线索：早先建、本月才转的不进本月，总览卡、列表同一个数；全部再和 X³ 一致", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 6, "线索");
    await 建项目(c, 4, "商机");
    await 建项目(c, 8, "商机", { at: 时刻.更早, 转于: 时刻.本月 });
    const 月 = await 看(c, "本月");
    expect(月.子.转商机).toEqual({ 比例: 4 / 10, 分母: "总线索" });
    expect(月.主.转商机).toEqual({ 比例: 4 / 10, 分母: "总线索" });
    expect(月.列表).toMatchObject({ 分子: 4, 分母: 10 });
    expect(月.子.商机).toBe(12); // 个数照旧按进商机的时间数
    const 总 = await 看(c, "全部");
    expect(总.子.转商机.比例).toBe(12 / 18);
    expect(总.列表).toMatchObject({ 分子: 12, 分母: 18 });
    const x3 = await runQuery({ metric: "lead_conversion", groupBy: "sales", from: null, to: null }, DEFAULT_BUSINESS);
    expect(x3.find((r) => r.label === c.channelOwnerName)?.note).toBe("12/18");
  });

  it("有效线索是 0 条：写空", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 2, "线索", { 判定: "无效线索" });
    await 建项目(c, 1, "商机");
    expect((await 看(c, "全部")).子.转商机).toEqual({ 比例: null, 分母: "有效线索" });
  });

  it("低效预警和页面同一个数：有效线索都没转、转的全是没判过的，报 0%", async () => {
    const c = await 建渠道("甲");
    await 建项目(c, 20, "线索", { 判定: "有效线索" });
    await 建项目(c, 15, "商机");
    const { 子 } = await 看(c, "全部");
    expect(子.转商机.比例).toBe(0);
    expect(子.预警.map((w) => w.项)).toEqual([[{ 指标: "转化", 值: "0%" }]]);
  });
});
