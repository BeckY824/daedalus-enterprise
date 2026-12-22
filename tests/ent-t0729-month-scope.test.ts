/**
 * T-0729：按月问数超过 12 个月时，模型把全部月份的合计说成「最近 12 个月合计」。
 * 数没错，错在交给模型的话：现在把合计的范围、列出的范围写成数据格，说明里先说「全部 K 个月合计」。
 * K 是有数据的月份数（空月不出行），不是日历月数。数据全是编造的；时钟固定注入，月份都从它往前推。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 合计照抄规则, 指标合计 } from "@/lib/agent/answer-totals";
import { dayjs } from "@/lib/utils";

const 现在 = dayjs(new Date(2001, 5, 15, 12));
/** 往前第 n 个月的月中正午 */
const 月前 = (n: number) => 现在.subtract(n, "month");
const 月名 = (n: number) => 月前(n).format("YYYY-MM");
const 造行 = (月们: number[], 币们: (string | undefined)[] = [undefined]) =>
  月们.flatMap((n) => 币们.map((币, i) => ({ label: 币们.length > 1 ? `${月名(n)}（${币}）` : 月名(n), value: (n + 1) * (i + 1), ...(币 ? { currency: 币 } : {}) })));
/** 从早到晚的 n 个连续月，最后一个是本月 */
const 连月 = (n: number) => Array.from({ length: n }, (_, i) => n - 1 - i);
const 顺序对 = (话: string, k: number) => {
  const 位 = [`全部 ${k} 个月合计`, `共 ${k} 个月，只列了最近 12 个月`, "不得把这个合计写成最近 12 个月的合计"].map((s) => 话.indexOf(s));
  expect(位, 话).not.toContain(-1);
  expect([...位].sort((a, b) => a - b), 话).toEqual(位);
};

describe("指标合计：按月列不全时先说合计的范围", () => {
  it("16 个月：合计范围、列出范围的首末月和月数都对，说明先说全部、再说只列了", () => {
    const 行 = 造行(连月(16));
    const r = 指标合计("contract_count", 行, 16, 12, true)!;
    expect(r.合计范围).toBe(`${月名(15)} ~ ${月名(0)}，有数据的 16 个月`);
    expect(r.列出范围).toBe(`${月名(11)} ~ ${月名(0)}，有数据的最近 12 个月`);
    expect(r.合计).toBe(136);
    顺序对(String(r.合计说明), 16);
    expect(String(r.合计说明)).toContain(`${月名(15)} ~ ${月名(0)}`);
  });
  it("16 个月里缺 3 个月：K 是有数据的 13 个月，首末月不变", () => {
    const r = 指标合计("contract_count", 造行(连月(16).filter((n) => ![4, 5, 9].includes(n))), 13, 12, true)!;
    expect(r.合计范围).toBe(`${月名(15)} ~ ${月名(0)}，有数据的 13 个月`);
    expect(r.列出范围).toBe(`${月名(14)} ~ ${月名(0)}，有数据的最近 12 个月`);
    expect(String(r.合计说明)).toContain("有数据的月份");
    // 让模型照写的两句引号话也要带「有数据的月份」和首末月，不然 13 个会被当成日历月
    expect(String(r.合计说明)).toContain(`「全部 13 个月合计（${月名(15)} ~ ${月名(0)}，有数据的月份）」`);
    expect(String(r.合计说明)).toContain(`「共 13 个月，只列了最近 12 个月（${月名(14)} ~ ${月名(0)}，有数据的月份）」`);
    顺序对(String(r.合计说明), 13);
  });
  it("一个月两种币两行：说 16 个月、不说 32 行，各币分开合", () => {
    const r = 指标合计("contract_amount", 造行(连月(16), ["CNY", "USD"]), 32, 24, true)!;
    expect(r.合计范围).toContain("有数据的 16 个月");
    expect(String(r.合计说明)).not.toMatch(/32|24/);
    expect(r.分币种合计).toEqual(expect.arrayContaining([{ 币种: "CNY", 合计: 136 }, { 币种: "USD", 合计: 272 }]));
  });
  it("正好 12 个月不加，13 个月加", () => {
    const 十二 = 指标合计("contract_count", 造行(连月(12)), 12, 12, true)!;
    expect(十二.合计范围).toBeUndefined();
    expect(十二.列出范围).toBeUndefined();
    expect(String(十二.合计说明)).not.toMatch(/只列了|个月合计/);
    const 十三 = 指标合计("contract_count", 造行(连月(13)), 13, 12, true)!;
    expect(十三.合计范围).toContain("有数据的 13 个月");
    顺序对(String(十三.合计说明), 13);
  });
  it("提示词共用的规则：按月的合计先说范围再说数", () => {
    expect(合计照抄规则).toContain("合计范围");
    expect(合计照抄规则).toContain("先说范围再说数");
  });
});

describe("经 query_metric 问（原入口）", () => {
  type 数据 = Record<string, unknown> & { rows: { label: string; value: number }[]; 合计?: unknown };
  let 我: { id: string; name: string };
  let 客户: string;
  const 问 = async (args: Record<string, unknown>) => {
    const r = await 以谁的身份(我.id, () =>
      TOOLS.find((t) => t.name === "query_metric")!.run({ groupBy: "month", from: null, to: null, ...args }, { userId: 我.id, userName: 我.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
    );
    return { summary: r.summary, data: r.data as 数据, 全文: JSON.stringify(r) };
  };
  const 建单 = async (at: Date, 序: number) => {
    const p = await prisma.project.create({ data: { name: `编造单${序}`, customerId: 客户, ownerId: 我.id, creatorId: 我.id, phase: "订单", node: "合同签订", currency: "CNY", amount: 100, contractAmount: 100, createdAt: at } as never });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", userId: 我.id, at } as never });
  };
  /** 每个指标在某一刻记一笔 */
  const 记一笔: Record<string, (at: Date, 序: number) => Promise<unknown>> = {
    contract_amount: 建单,
    contract_count: 建单,
    leads_count: (at, 序) => prisma.project.create({ data: { name: `编造线索${序}`, customerId: 客户, ownerId: 我.id, creatorId: 我.id, phase: "线索", createdAt: at } as never }),
    customers_count: (at, 序) => prisma.customer.create({ data: { name: `编造客户${序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: 我.id, createdAt: at } }),
    followups_count: (at) => prisma.followUp.create({ data: { customerId: 客户, ownerId: 我.id, type: "PHONE", title: "编造的沟通", content: "编造的沟通内容", occurredAt: at } as never }),
  };

  beforeEach(async () => {
    await resetDb();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在.toDate());
    vi.stubEnv("CRM_ENTERPRISE", "1");
    我 = await prisma.user.create({ data: { email: "dir", name: "总管理甲", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } });
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    忘掉企业版范围();
    // 底座客户建在 15 个月前那个月：新增客户按月也正好 16 个月
    客户 = (await prisma.customer.create({ data: { name: "编造底座客户", phone: "13900000001", salesOwnerId: 我.id, createdAt: 月前(15).toDate() } })).id;
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it.each([["contract_amount", 100], ["contract_count", 1], ["leads_count", 1], ["customers_count", 1], ["followups_count", 1]] as const)("%s 按月 16 个月：先说全部 16 个月合计，没有互相打架的话", async (metric, 每笔) => {
    for (const n of 连月(16)) if (!(metric === "customers_count" && n === 15)) await 记一笔[metric](月前(n).toDate(), n);
    const { summary, data, 全文 } = await 问({ metric });
    expect(data.rows).toHaveLength(12);
    expect(data.合计范围).toBe(`${月名(15)} ~ ${月名(0)}，有数据的 16 个月`);
    expect(data.列出范围).toBe(`${月名(11)} ~ ${月名(0)}，有数据的最近 12 个月`);
    顺序对(String(data.合计说明), 16);
    expect(metric === "contract_amount" ? data.分币种合计 : data.合计).toEqual(metric === "contract_amount" ? [{ 币种: "CNY", 合计: 16 * 每笔 }] : 16 * 每笔);
    expect(summary).toContain("只列了有数据的最近 12 个月，共 16 个月");
    expect(全文).not.toContain("只看了前");
    expect(全文).not.toContain("下「全部」的结论");
  });

  it("带起止、跨年 14 个月：范围和合计都只在这段内", async () => {
    for (const n of 连月(16)) await 建单(月前(n).toDate(), n);
    const { data } = await 问({ metric: "contract_count", from: 月前(14).startOf("month").format("YYYY-MM-DD"), to: 月前(1).endOf("month").format("YYYY-MM-DD") });
    expect(data.合计范围).toBe(`${月名(14)} ~ ${月名(1)}，有数据的 14 个月`);
    expect(data.合计).toBe(14);
  });

  it("月界：某月 1 号 00:30 算这个月，前一天 23:30 算上个月（北京时间）", async () => {
    const 月初 = 月前(2).startOf("month");
    expect(月初.toDate().getTimezoneOffset()).toBe(-480);
    await 建单(月初.add(30, "minute").toDate(), 1);
    await 建单(月初.subtract(30, "minute").toDate(), 2);
    const { data } = await 问({ metric: "contract_count" });
    expect(data.rows.map((r) => [r.label, r.value])).toEqual([[月名(3), 1], [月名(2), 1]]);
  });

  it("转化率按月 16 个月：没有合计，也没有合计范围", async () => {
    for (const n of 连月(16)) await 记一笔.leads_count(月前(n).toDate(), n);
    const { summary, data } = await 问({ metric: "lead_conversion" });
    expect(data.rows).toHaveLength(12);
    expect(data).not.toHaveProperty("合计");
    expect(data).not.toHaveProperty("合计范围");
    expect(data).not.toHaveProperty("列出范围");
    expect(summary).toContain("只列了有数据的最近 12 个月，共 16 个月");
  });

  it("按渠道 14 行：不是按月，summary 逐字不变", async () => {
    for (let i = 0; i < 14; i++) {
      const ch = await prisma.channel.create({ data: { name: `编造渠道${i}`, channelOwnerId: 我.id } });
      await prisma.customer.create({ data: { name: `编造客户${i}`, phone: `1370000${String(i).padStart(4, "0")}`, salesOwnerId: 我.id, channelId: ch.id, createdAt: 月前(1).toDate() } });
    }
    await prisma.customer.delete({ where: { id: 客户 } });
    const { summary, data } = await 问({ metric: "customers_count", groupBy: "channel" });
    expect(summary).toMatch(/：14 行（只看了前12行，共14行）$/);
    expect(data).not.toHaveProperty("合计范围");
  });
});
