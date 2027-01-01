/**
 * E-1186：分类为「历史渠道」的主渠道（如只作历史整理用的 B2B）及其子渠道，不进「按渠道分组 / 排名」的统计；
 * 不按渠道分组的总数照常计入；选择侧仍不列历史渠道；渠道页列表仍列出并标记（统计为空 = 界面「—」）。
 * 每处统计各一条：渠道页统计与看板底数、总览按渠道（byChannel / byAttribution）、报表按渠道（客户数、线索数、签约数）。
 * 日期一律相对注入 / 当前时间算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/packs/channels/ui/ChannelsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { runQuery } from "@/lib/agent/report-run";
import { getBusiness } from "@/lib/business";
import { 加载复盘 } from "@/packs/board/ui/overview/data";
import Page from "@/app/(app)/channels/page";
import { readFileSync } from "node:fs";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 渠道不进分组统计 } from "@/lib/enterprise/channel-main-core";
import { 可选渠道条件 } from "@/lib/enterprise/channel-main";

let 老板 = "";
let 正常渠道 = "";
let 历史子渠道 = "";
let 正常客户 = "";
let 历史客户 = "";

const 近 = () => new Date(Date.now() - 3600_000);
const 区间 = () => ({ from: new Date(0), to: new Date(Date.now() + 86_400_000) });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  mocks.user = { ...mocks.user, id: 老板 };
  const 在售主 = await prisma.entChannelMain.create({ data: { name: "在售主渠道", category: "三方平台" } });
  const 历史主 = await prisma.entChannelMain.create({ data: { name: "历史主渠道", category: "历史渠道" } });
  正常渠道 = (await prisma.channel.create({ data: { name: "在售主渠道|甲", platform: "在售主渠道", mainId: 在售主.id, channelOwnerId: 老板 } })).id;
  历史子渠道 = (await prisma.channel.create({ data: { name: "历史主渠道|乙", platform: "历史主渠道", mainId: 历史主.id, channelOwnerId: 老板 } })).id;
  正常客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 老板, channelId: 正常渠道 } })).id;
  历史客户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13900000002", salesOwnerId: 老板, channelId: 历史子渠道 } })).id;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); });

describe("判定函数", () => {
  it("只有挂在历史渠道主渠道下的算；没挂主渠道、分类空、别的分类都照常统计", () => {
    expect(渠道不进分组统计({ main: { category: "历史渠道" } })).toBe(true);
    expect(渠道不进分组统计({ main: { category: " 历史渠道 " } })).toBe(true);
    expect(渠道不进分组统计({ main: { category: "三方平台" } })).toBe(false);
    expect(渠道不进分组统计({ main: { category: null } })).toBe(false);
    expect(渠道不进分组统计({ main: null })).toBe(false);
    expect(渠道不进分组统计(null)).toBe(false);
    expect(渠道不进分组统计(undefined)).toBe(false);
  });
});

describe("选择侧：新建客户 / 项目的渠道清单不列历史渠道", () => {
  it("可选渠道条件只留在售的", async () => {
    const 名 = (await prisma.channel.findMany({ where: 可选渠道条件, select: { name: true } })).map((c) => c.name);
    expect(名).toEqual(["在售主渠道|甲"]);
  });
});

describe("渠道页：列表照列、带标记；统计与看板底数不含历史渠道", () => {
  it("历史渠道的行仍在、带历史专用、没有统计；在售渠道的统计照旧", async () => {
    const 项目 = async (客户: string, name: string) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 老板, creatorId: 老板 } });
    await 项目(正常客户, "甲项目");
    await 项目(历史客户, "乙项目");
    const props = (await Page({ searchParams: Promise.resolve({}) } as never)).props as {
      rows: { id: string; 历史专用?: boolean; 统计?: { 关联项目: number }; 期统计?: unknown }[];
      看板底数: { 渠道ids?: string[] } | null;
    };
    expect(props.rows.map((r) => r.id).sort()).toEqual([正常渠道, 历史子渠道].sort());
    const 历 = props.rows.find((r) => r.id === 历史子渠道)!;
    const 正 = props.rows.find((r) => r.id === 正常渠道)!;
    expect(历.历史专用).toBe(true);
    expect(历.统计).toBeUndefined();
    expect(历.期统计).toBeUndefined();
    expect(正.历史专用).toBeUndefined();
    expect(正.统计?.关联项目).toBe(1);
    // 看板底数里也没有历史渠道的项目
    expect(JSON.stringify(props.看板底数)).not.toContain(历史子渠道);
    // 不按渠道分组的总数不受影响：两个项目都还在
    expect(await prisma.project.count()).toBe(2);
  });
});

describe("总览按渠道：历史渠道不进排名，总额照计", () => {
  it("byChannel / byAttribution 不含历史渠道，total 含", async () => {
    const 历史大类 = await prisma.channel.findUniqueOrThrow({ where: { id: 历史子渠道 } });
    await prisma.customer.update({ where: { id: 历史客户 }, data: { attributionChannelId: 历史大类.id } });
    await prisma.customer.update({ where: { id: 正常客户 }, data: { attributionChannelId: 正常渠道 } });
    await prisma.contract.create({ data: { customerId: 正常客户, amount: 100, signedAt: 近() } });
    await prisma.contract.create({ data: { customerId: 历史客户, amount: 900, signedAt: 近() } });
    const { from, to } = 区间();
    const r = await 加载复盘(from, to, "month");
    expect(r.byChannel.map((x) => x.id)).toEqual([正常渠道]);
    expect(r.byAttribution.map((x) => x.id)).toEqual([正常渠道]);
    expect(r.total).toEqual({ amount: 1000, count: 2 });
  });
});

describe("报表按渠道维度：历史渠道不出现，不按渠道分组的总数照计", () => {
  const 入参 = { from: null, to: null };
  it("客户数：按渠道只剩在售渠道，不分组 = 2", async () => {
    const b = await getBusiness();
    const 按渠道 = await runQuery({ metric: "customers_count", groupBy: "channel", ...入参 }, b);
    expect(按渠道.map((x) => x.label)).toEqual(["在售主渠道|甲"]);
    expect(await runQuery({ metric: "customers_count", groupBy: null, ...入参 }, b)).toEqual([expect.objectContaining({ value: 2 })]);
  });
  it("新增线索（按项目）：按渠道 / 按来源不含历史渠道，不分组 = 2", async () => {
    for (const [c, n] of [[正常客户, "甲"], [历史客户, "乙"]] as const) {
      const p = await prisma.project.create({ data: { name: `项目${n}`, customerId: c, ownerId: 老板, creatorId: 老板 } });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: null, toPhase: "线索", toNode: "x" } });
    }
    const b = await getBusiness();
    for (const g of ["channel", "source"] as const) {
      expect((await runQuery({ metric: "leads_count", groupBy: g, ...入参 }, b)).map((x) => x.label)).toEqual(["在售主渠道|甲"]);
    }
    expect(await runQuery({ metric: "leads_count", groupBy: null, ...入参 }, b)).toEqual([expect.objectContaining({ value: 2 })]);
  });
  it("签约单数（按项目进订单）：按渠道不含历史渠道，不分组 = 2", async () => {
    for (const [c, n] of [[正常客户, "甲"], [历史客户, "乙"]] as const) {
      const p = await prisma.project.create({ data: { name: `订单${n}`, customerId: c, ownerId: 老板, creatorId: 老板, phase: "订单", node: "交付验收", amount: 10, currency: "CNY" } });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: 近() } });
    }
    const b = await getBusiness();
    expect((await runQuery({ metric: "contract_count", groupBy: "channel", ...入参 }, b)).map((x) => x.label)).toEqual(["在售主渠道|甲"]);
    expect(await runQuery({ metric: "contract_count", groupBy: null, ...入参 }, b)).toEqual([expect.objectContaining({ value: 2 })]);
  });
});

describe("没统计的历史渠道显示「—」不是 0（源码守卫，界面渲染由实操看）", () => {
  const 读 = (f: string) => readFileSync(`src/packs/channels/ui/${f}`, "utf8");
  it("列表：数字 / 转化 / 钱 / 产出比列和主渠道汇总行，没有统计（或历史汇总行）一律返回「—」", () => {
    const v = 读("ChannelsView.tsx");
    expect(v).toContain("const 无统计 = ");
    expect(v).toMatch(/if \(无统计\(r\)\) return 无;[^\n]*\n\s*const n = 统计\(r\)\[键\]/);
    expect(v).toMatch(/if \(无统计\(r\)\) return 无;\n\s*const z = 统计\(r\)\[键\]/);
    expect(v).toContain("if (无统计(r) || !统计(r)[键].length) return 无;");
    // 旧两处 + MQL 合格率、SQL 有效率两列（各自 if (无统计(r)) return 无;，没统计一律「—」）
    expect((v.match(/if \(无统计\(r\)\) return 无;\n\s*const s = 统计\(r\)/g) ?? []).length).toBe(4);
  });
  it("抽屉：没有统计的历史渠道，关联数字格返回「—」", () => {
    const d = 读("ChannelDrawer.tsx");
    expect(d).toMatch(/if \(!st \|\| row\.历史专用\) return 无;/);
  });
});

describe("首页 AI list_channels：历史渠道标历史专用、不带数", () => {
  it("历史渠道不带客户数 / 签约额，在售渠道照给", async () => {
    await prisma.contract.create({ data: { customerId: 历史客户, amount: 900, signedAt: 近() } });
    await prisma.contract.create({ data: { customerId: 正常客户, amount: 100, signedAt: 近() } });
    const ctx = { userId: 老板, userName: "老板", b: { customer: "学员", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] } as ToolContext;
    const r = await TOOL_MAP.get("list_channels")!.run({}, ctx);
    const 行 = r.data as Record<string, unknown>[];
    const 历 = 行.find((x) => x.名称 === "历史主渠道|乙")!;
    const 正 = 行.find((x) => x.名称 === "在售主渠道|甲")!;
    expect(历.历史专用).toBe(true);
    expect(Object.keys(历)).not.toContain("直接带来");
    expect(Object.keys(历)).not.toContain("这条链的签约额");
    expect(JSON.stringify(历)).not.toContain("900");
    expect(正.直接带来).toBe(1);
    expect(正.历史专用).toBeUndefined();
  });
});
