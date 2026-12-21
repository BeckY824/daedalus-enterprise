/**
 * T-0703（3703 实操 T-0642 补测）：首页 AI 问数正文的合计靠模型心算出错（表各行合计 320.1 万，正文写「合计约 213.6 万」），
 * 另把「直接带来客户数」说成「签约笔数」。修法：合计由工具算好、与各行之和相等；提示词写死「合计照抄、指标名照工具口径名」。
 * 入口：首页 X³ 与飞书卡入站同走 runAgent，这里经 runAgent 原问法（意图直连）走一遍。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 合计照抄规则, 指标合计 } from "@/lib/agent/answer-totals";

type 消息 = { role: string; content: string };
let 回答轮次: 消息[][] = [];
let 决策轮次: 消息[][] = [];
const 抄 = (ms: { role: string; content: unknown }[]) => ms.map((m) => ({ role: m.role, content: String(m.content ?? "") }));

vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "系统提示",
  chatMessagesJSON: async () => ({ final: true }),
  chatTextStream: async (ms: { role: string; content: unknown }[], _o: unknown, onToken: (t: string) => void) => {
    回答轮次.push(抄(ms));
    onToken("好的");
    return "好的";
  },
  chatTools: async (ms: { role: string; content: unknown }[]) => {
    决策轮次.push(抄(ms));
    return { text: "", toolCalls: [] };
  },
}));

let 我: { id: string };
const ctx = () => ({ userId: 我.id, userName: "甲", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;

type 行 = Record<string, unknown>;

/** 造 n 个渠道，第 i 个渠道带 i+1 位客户（最后一位是转介绍来的）、每位客户签 1 笔 (i+1)*1000 */
async function 造渠道(n: number) {
  for (let i = 0; i < n; i++) {
    const ch = await prisma.channel.create({ data: { name: `渠道${String(i).padStart(2, "0")}`, channelOwnerId: 我.id } });
    let 上游: string | null = null;
    for (let k = 0; k <= i; k++) {
      const c: { id: string } = await prisma.customer.create({
        data: { name: `客${i}-${k}`, phone: `139${String(i).padStart(3, "0")}${String(k).padStart(5, "0")}`, followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 我.id, channelId: ch.id, ...(k === i && i > 0 ? { referrerCustomerId: 上游 } : {}) },
      });
      上游 = c.id;
      await prisma.contract.create({ data: { customerId: c.id, amount: (i + 1) * 1000, signedAt: 北京时刻(`${北京日期(-1)} 10:00`) } });
    }
  }
}

beforeEach(async () => {
  await resetDb();
  回答轮次 = [];
  决策轮次 = [];
  我 = await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "SALES", password: "x" } });
});
afterAll(async () => { await prisma.$disconnect(); });

const 数 = (s: unknown) => Number(String(s).replace(/[^\d.]/g, ""));

describe("list_channels 带合计行（T-0703）", () => {
  it("合计行的客户数、签约额等于各渠道行之和", async () => {
    await 造渠道(4);
    const data = (await 用("list_channels").run({}, ctx())).data as 行[];
    const 渠道行 = data.filter((r) => !r.合计行);
    const 合计 = data.filter((r) => r.合计行);
    expect(渠道行).toHaveLength(4);
    expect(合计).toHaveLength(1);
    expect(data.at(-1)).toBe(合计[0]);
    const 和 = (k: string) => 渠道行.reduce((s, r) => s + Number(r[k]), 0);
    expect(合计[0].直接带来, `期望 ${和("直接带来")}`).toBe(和("直接带来"));
    expect(合计[0].连转介绍一共, `期望 ${和("连转介绍一共")}`).toBe(和("连转介绍一共"));
    const 期望额 = 渠道行.reduce((s, r) => s + 数(r.这条链的签约额), 0);
    expect(数(合计[0].这条链的签约额), `期望 ${期望额}`).toBeCloseTo(期望额, 2);
    expect(String(合计[0].合计说明)).toContain("客户数");
    expect(String(合计[0].合计说明)).toContain("不是签约笔数");
  });

  it("边界：只有 1 个渠道不加合计行；0 个仍是空数组", async () => {
    expect((await 用("list_channels").run({}, ctx())).data).toEqual([]);
    await 造渠道(1);
    const data = (await 用("list_channels").run({}, ctx())).data as 行[];
    expect(data).toHaveLength(1);
    expect(data[0].合计行).toBeUndefined();
  });

  it("边界：恰好 50 个渠道（取数上限）合计行写明只合计了前 50 个；49 个不写", async () => {
    await 造渠道(2);
    const 少 = (await 用("list_channels").run({}, ctx())).data as 行[];
    expect(String(少.at(-1)!.合计说明)).not.toContain("只列了前");
    await resetDb();
    我 = await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "SALES", password: "x" } });
    for (let i = 0; i < 51; i++) await prisma.channel.create({ data: { name: `空渠道${i}`, channelOwnerId: 我.id } });
    const 多 = (await 用("list_channels").run({}, ctx())).data as 行[];
    expect(多.filter((r) => !r.合计行)).toHaveLength(50);
    expect(String(多.at(-1)!.合计说明)).toContain("只列了前 50 个");
  });
});

describe("query_metric 带合计（T-0703）", () => {
  it("签约金额按渠道：合计等于各行之和（含超过 12 行被截断时合计是全部行的）", async () => {
    await 造渠道(14);
    const r = (await 用("query_metric").run({ metric: "contract_amount", groupBy: "channel" }, ctx())).data as { rows: { value: number }[]; 总行数: number; 合计: string; 合计说明: string };
    expect(r.总行数).toBe(14);
    expect(r.rows).toHaveLength(12);
    const 全 = (await 用("query_metric").run({ metric: "contract_amount", groupBy: "channel" }, ctx())).data as typeof r;
    // 期望：14 个渠道，第 i 个有 i+1 笔、每笔 (i+1)*1000
    let 期望 = 0;
    for (let i = 0; i < 14; i++) 期望 += (i + 1) * (i + 1) * 1000;
    expect(数(全.合计), `期望 ${期望}`).toBeCloseTo(期望, 2);
    expect(r.合计说明).toContain("上面只列了 12 行");
  });

  it("多币种：金额按币种分开合，不换汇（纯函数）", () => {
    const r = 指标合计("contract_amount", [{ value: 100, currency: "CNY" }, { value: 50, currency: "USD" }, { value: 25.5, currency: "CNY" }], 3, 3) as { 合计: string; 分币种合计: { 币种: string; 合计: number }[] };
    expect(r.分币种合计).toEqual([{ 币种: "CNY", 合计: 125.5 }, { 币种: "USD", 合计: 50 }]);
    expect(r.合计).toContain("·");
    expect(指标合计("lead_conversion", [{ value: 10 }, { value: 20 }], 2, 2)).toBeNull();
  });

  it("签约单数 / 客户数按渠道：合计是数字、等于各行之和", async () => {
    await 造渠道(3);
    const r = (await 用("query_metric").run({ metric: "customers_count", groupBy: "channel" }, ctx())).data as { rows: { value: number }[]; 合计: number };
    expect(r.合计).toBe(r.rows.reduce((s, x) => s + x.value, 0));
  });

  it("只有一行（不分组）不加合计", async () => {
    await 造渠道(2);
    const r = (await 用("query_metric").run({ metric: "customers_count" }, ctx())).data as Record<string, unknown>;
    expect(r.合计).toBeUndefined();
  });
});

describe("提示词写着合计照抄、指标名不改（静态 + 原问法）", () => {
  it("规则本身写明：合计照抄、不许心算、指标名照口径名", () => {
    expect(合计照抄规则).toContain("照抄");
    expect(合计照抄规则).toContain("不许自己加减");
    expect(合计照抄规则).toContain("不许改名");
    expect(合计照抄规则).toContain("不是签约笔数");
  });

  it("原问法「哪个渠道带来的客户最多」（直连 list_channels）：系统提示、最终回答要求都带规则，交给模型的数据里有合计行", async () => {
    delete process.env.AGENT_INTENTS;
    await 造渠道(3);
    const { runAgent } = await import("@/lib/agent/run");
    await runAgent({ question: "哪个渠道带来的客户最多？", user: { id: 我.id, name: "甲" }, b: { customer: "学员", brief: "", statusLabels: {}, 术语: {} } as never });
    expect(回答轮次).toHaveLength(1);
    const 全文 = 回答轮次[0].map((m) => m.content).join("\n");
    expect(全文).toContain("【合计行】");
    expect(回答轮次[0][0].content).toContain(合计照抄规则);
    expect(回答轮次[0].at(-1)!.content).toContain(合计照抄规则);
  });
});
