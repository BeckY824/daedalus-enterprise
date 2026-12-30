/**
 * T-0703（3703 实操 T-0642 补测）：首页 AI 问数正文的合计靠模型心算出错（表各行合计 320.1 万，正文写「合计约 213.6 万」），
 * 另把「直接带来客户数」说成「签约笔数」。修法：合计由工具算好、与各行之和相等；提示词写死「合计照抄、指标名照工具口径名」。
 * 入口：首页 X³ 与飞书卡入站同走 runAgent，这里经 runAgent 原问法（意图直连）走一遍。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 合计文字 } from "@/lib/currency";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 合计照抄规则, 指标合计 } from "@/lib/agent/answer-totals";

type 消息 = { role: string; content: string };
let 回答轮次: 消息[][] = [];
let 决策轮次: 消息[][] = [];
const 抄 = (ms: { role: string; content: unknown }[]) => ms.map((m) => ({ role: m.role, content: String(m.content ?? "") }));

const authMock = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => authMock.user }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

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

  it("边界：正好 50 个不写「多于」「只列了前」；51 个才写，且合计说明里的个数 = 实际合计的个数", async () => {
    for (let i = 0; i < 50; i++) await prisma.channel.create({ data: { name: `空渠道${i}`, channelOwnerId: 我.id } });
    const 正好 = (await 用("list_channels").run({}, ctx())).data as 行[];
    expect(正好.filter((r) => !r.合计行)).toHaveLength(50);
    expect(String(正好.at(-1)!.合计说明)).not.toContain("多于");
    expect(String(正好.at(-1)!.合计说明)).not.toContain("只列了前");
    await prisma.channel.create({ data: { name: "空渠道50", channelOwnerId: 我.id } });
    const 多 = (await 用("list_channels").run({}, ctx())).data as 行[];
    expect(多.filter((r) => !r.合计行)).toHaveLength(50);
    expect(String(多.at(-1)!.合计说明)).toContain("只列了前 50 个");
    expect(String(多.at(-1)!.合计说明)).toContain("合计只是这 50 个的");
  });

  it("51 个渠道、前 50 个里有 3 个历史专用：说明写历史专用 3 个不计、合计只是这 47 个的，与上面实际合进去的个数一致", async () => {
    const 历史主 = await prisma.entChannelMain.create({ data: { name: "历史主渠道", category: "历史渠道" } });
    const 起 = 北京时刻(`${北京日期(-2)} 10:00`).getTime();
    for (let i = 0; i < 51; i++) {
      // 最早建的（i=0）排在第 51 位被截掉；10 / 20 / 30 号是历史专用
      const 历史 = [10, 20, 30].includes(i);
      await prisma.channel.create({ data: { name: `渠道${i}`, channelOwnerId: 我.id, createdAt: new Date(起 + i * 1000), ...(历史 ? { mainId: 历史主.id } : {}) } });
    }
    const data = (await 用("list_channels").run({}, ctx())).data as 行[];
    const 行们 = data.filter((r) => !r.合计行);
    expect(行们).toHaveLength(50);
    expect(行们.filter((r) => r.历史专用)).toHaveLength(3);
    const 说明 = String(data.at(-1)!.合计说明);
    const 合进去 = 行们.filter((r) => !r.历史专用).length;
    expect(合进去).toBe(47);
    expect(说明).toContain("上面 47 个渠道");
    expect(说明).toContain("只列了前 50 个");
    expect(说明).toContain("历史专用 3 个不计");
    expect(说明).toContain("合计只是这 47 个的");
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

  it("规则只约束带合计字段的 query_metric / list_channels；没有「占比一律」（没有工具出占比，不挡百分比问法）", () => {
    expect(合计照抄规则).toContain("query_metric");
    expect(合计照抄规则).toContain("list_channels");
    expect(合计照抄规则).not.toContain("占比一律");
    expect(合计照抄规则).not.toContain("占比");
    // 不出现别的工具名：query_records / get_customer 等的结果不在这条规则管
    for (const 别的 of ["query_records", "get_customer", "search_customers", "list_projects"]) expect(合计照抄规则).not.toContain(别的);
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

describe("项目模式：list_channels 的签约额与 query_metric 同数（T-0703 审修，口径 T-0642）", () => {
  let 老板 = "";
  const 项目模式 = { ...DEFAULT_BUSINESS, projectMode: true };
  type 指标行 = { label: string; value: number; currency?: string };
  const 指标 = async (userId: string) => (await 用("query_metric").run({ metric: "contract_amount", groupBy: "channel" }, { userId, userName: "x", b: 项目模式, recordOffset: 0, proposals: [] })).data as { rows: 指标行[]; 合计?: string };
  const 单 = async (渠道: string, 名: string, 金额: number, 序: number, 币种 = "CNY") => {
    const 客 = await prisma.customer.create({ data: { name: `客${名}`, phone: `1390000${序}000`, salesOwnerId: 老板, channelId: 渠道 } });
    const p = await prisma.project.create({ data: { name: `订单${名}`, customerId: 客.id, ownerId: 老板, creatorId: 老板, channelId: 渠道, phase: "订单", node: "交付验收", amount: 金额, currency: 币种, signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "交付验收", at: new Date(Date.now() - 3600_000) } });
    return 客.id;
  };
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting("business", { projectMode: true } as never);
    老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
    authMock.user = { ...authMock.user, id: 老板 };
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

  it("各渠道签约额和合计行 = query_metric contract_amount 按渠道（含外币）；老合同表里的钱不算", async () => {
    const 甲 = (await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板 } })).id;
    const 乙 = (await prisma.channel.create({ data: { name: "渠道乙", channelOwnerId: 老板 } })).id;
    const 客甲 = await 单(甲, "甲", 3000, 1);
    await 单(甲, "甲二", 100.5, 2, "USD");
    await 单(乙, "乙", 4500, 3);
    // 直接建在订单阶段、没有「商机进订单」记录的项目：渠道页的累计成交会算，query_metric 签约金额不算；AI 两处报的数必须同一个（都不算）
    const 丁 = (await prisma.channel.create({ data: { name: "渠道丁", channelOwnerId: 老板 } })).id;
    const 客丁 = await prisma.customer.create({ data: { name: "客丁", phone: "13900005000", salesOwnerId: 老板, channelId: 丁 } });
    await prisma.project.create({ data: { name: "订单丁", customerId: 客丁.id, ownerId: 老板, creatorId: 老板, channelId: 丁, phase: "订单", node: "交付验收", amount: 6000, currency: "CNY" } });
    // 老合同表里另有一笔（项目模式下老入口已关，这笔不该再被当成签约额）
    await prisma.contract.create({ data: { customerId: 客甲, amount: 999, signedAt: 北京时刻(`${北京日期(-1)} 10:00`) } });

    const 指 = await 指标(老板);
    expect(指.rows.length).toBeGreaterThanOrEqual(3);
    const data = (await 用("list_channels").run({}, { userId: 老板, userName: "老板", b: 项目模式, recordOffset: 0, proposals: [] })).data as 行[];
    for (const 名 of ["渠道甲", "渠道乙"]) {
      const 格 = String(data.find((r) => r.名称 === 名)!.这条链的签约额);
      const 对 = 指.rows.filter((r) => r.label.replace(/（.*）$/, "") === 名);
      expect(对.length).toBeGreaterThan(0);
      for (const r of 对) expect(格, `${名} 应含 query_metric 的 ${r.currency ?? "CNY"} ${r.value}`).toContain(合计文字([{ 币种: r.currency ?? "CNY", 合计: r.value }]));
      expect(格).not.toContain("999");
    }
    expect(String(data.find((r) => r.名称 === "渠道丁")!.这条链的签约额)).toBe("0");
    expect(指.rows.some((r) => r.label.includes("渠道丁") && r.value > 0)).toBe(false);
    const 合计 = data.find((r) => r.合计行)!;
    expect(合计.这条链的签约额).toBe(指.合计);
  });

  it("销售登录看：list_channels 每个渠道的签约额，等于他自己问 query_metric 得到的数", async () => {
    const 员工 = (await prisma.user.create({ data: { email: "yuan", name: "员工", title: "销售", role: "SALES", password: "x" } })).id;
    const 丙 = (await prisma.channel.create({ data: { name: "渠道丙", channelOwnerId: 老板 } })).id;
    await 单(丙, "丙", 8000, 4);
    authMock.user = { ...authMock.user, id: 员工, role: "SALES" };
    const 指 = await 指标(员工);
    const data = (await 用("list_channels").run({}, { userId: 员工, userName: "员工", b: 项目模式, recordOffset: 0, proposals: [] })).data as 行[];
    const 行 = data.find((r) => r.名称 === "渠道丙")!;
    const 对 = 指.rows.filter((r) => r.label.replace(/（.*）$/, "") === "渠道丙");
    expect(行.这条链的签约额).toBe(对.length ? 合计文字(对.map((r) => ({ 币种: r.currency ?? "CNY", 合计: r.value }))) : 0);
  });
});
