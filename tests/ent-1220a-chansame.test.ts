/**
 * T-0642：首页 AI「哪个渠道签约最多」（list_channels）和「各渠道签约金额」（query_metric）同源。
 * 企业版只用项目：合同表是空的，签约额只能按项目签约口径算（同一个取数函数 runQuery）；
 * 财务管理 / 多合同开关两态下，两句各渠道金额一致（含外币单、两位小数）。日期一律相对当前时间，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 认意图 } from "@/lib/agent/intents";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

let 老板 = "";
const ctx = () => ({ userId: 老板, userName: "老板", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as unknown as ToolContext);

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  const 渠道甲 = (await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板 } })).id;
  const 渠道乙 = (await prisma.channel.create({ data: { name: "渠道乙", channelOwnerId: 老板 } })).id;
  await prisma.channel.create({ data: { name: "渠道丙", channelOwnerId: 老板 } });
  const 单 = async (名: string, 渠道: string, 金额: number, 币种: string, 序: number) => {
    const c = await prisma.customer.create({ data: { name: `客户${名}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 老板, channelId: 渠道 } });
    const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 老板, creatorId: 老板, channelId: 渠道, phase: "订单", node: "x", amount: 金额, currency: 币种, signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date(Date.now() - 3600_000) } });
  };
  await 单("甲一", 渠道甲, 1234.56, "USD", 1);
  await 单("甲二", 渠道甲, 800, "CNY", 2);
  await 单("乙一", 渠道乙, 99.5, "USD", 3);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

const 取 = async () => {
  const 渠道 = (await TOOL_MAP.get("list_channels")!.run({}, ctx())).data as { 名称: string; 这条链的签约额: unknown }[];
  const 指标 = (await TOOL_MAP.get("query_metric")!.run({ metric: "contract_amount", groupBy: "channel" }, ctx())).data as { rows: { label: string; value: number; currency?: string }[] };
  return { 渠道, 指标 };
};
const 数 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

for (const 开 of [false, true]) {
  describe(`财务管理 / 多合同 ${开 ? "开" : "关"}`, () => {
    beforeEach(async () => { await 写能力开关("finance-mgmt", 开); await 写能力开关("multi-contract", 开); 清能力缓存(); invalidateSettingsCache(); });
    afterEach(async () => { await 写能力开关("finance-mgmt", undefined); await 写能力开关("multi-contract", undefined); 清能力缓存(); });

    it("合同表空、项目有签约：list_channels 各渠道签约额 = query_metric 各渠道签约金额（外币、两位小数）", async () => {
      expect(await prisma.contract.count()).toBe(0);
      const { 渠道, 指标 } = await 取();
      const 渠道串 = (名: string) => String(渠道.find((c) => c.名称 === 名)!.这条链的签约额);
      // query_metric 有数的每一行，list_channels 那一格必须含同样的币种金额
      expect(指标.rows.length).toBeGreaterThan(0);
      for (const r of 指标.rows) {
        const 名 = r.label.replace(/（.*）$/, "");
        expect(渠道串(名)).toContain(数(r.value));
      }
      expect(渠道串("渠道甲")).toContain("1,234.56");
      expect(渠道串("渠道乙")).toContain("99.5");
      expect(渠道串("渠道丙")).toBe("0");
    });
  });
}

describe("T-0642 审后：按渠道 id 配、遮金额", () => {
  const 列 = async (u: string) => (await TOOL_MAP.get("list_channels")!.run({}, { ...ctx(), userId: u })).data as { 名称: string; 这条链的签约额: unknown }[];
  const 建单 = async (名: string, 渠道: string, 金额: number, 创建: string, 负责: string, 序: number) => {
    const c = await prisma.customer.create({ data: { name: `客户${名}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 负责, channelId: 渠道 } });
    const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 负责, creatorId: 创建, channelId: 渠道, phase: "订单", node: "x", amount: 金额, currency: "CNY", signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 创建, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date(Date.now() - 3600_000) } });
  };
  it("渠道名互为前缀 / 带（旧）：金额不串", async () => {
    const 旧 = (await prisma.channel.create({ data: { name: "渠道甲（旧）", channelOwnerId: 老板 } })).id;
    await 建单("旧一", 旧, 7777, 老板, 老板, 21);
    const r = await 列(老板);
    const 串 = (n: string) => String(r.find((c) => c.名称 === n)!.这条链的签约额);
    expect(串("渠道甲（旧）")).toContain("7,777");
    expect(串("渠道甲")).not.toContain("7,777");
    expect(串("渠道甲")).toContain("1,234.56");
  });
  it("非管理员只因自己创建才看得到的项目：金额不进签约额", async () => {
    const 员 = (await prisma.user.create({ data: { email: "m1", name: "员", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 员, bizRole: "channel_ops" } });
    const 渠道 = (await prisma.channel.create({ data: { name: "渠道丁", channelOwnerId: 老板 } })).id;
    await 建单("丁一", 渠道, 5555, 员, 老板, 31);
    const r = await 列(员);
    const 丁 = r.find((c) => c.名称 === "渠道丁");
    expect(丁).toBeTruthy();
    expect(String(丁!.这条链的签约额)).not.toContain("5,555");
  });
});

describe("T-0642 实操补：渠道多于 50 个、签约在旧渠道里", () => {
  const 建单 = async (名: string, 渠道: string, 金额: number, 序: number) => {
    const c = await prisma.customer.create({ data: { name: `客户${名}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: 老板, channelId: 渠道 } });
    const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 老板, creatorId: 老板, channelId: 渠道, phase: "订单", node: "x", amount: 金额, currency: "CNY", signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date(Date.now() - 3600_000) } });
  };
  beforeEach(async () => {
    const 旧 = (await prisma.channel.create({ data: { name: "渠道旧签", channelOwnerId: 老板, createdAt: new Date(1_000) } })).id;
    await 建单("旧签一", 旧, 9999, 41);
    await prisma.channel.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ name: `新渠道${i}`, channelOwnerId: 老板, createdAt: new Date(Date.now() - 1000 * (i + 1)) })) });
  });
  const 列 = async (args: Record<string, unknown>, u = 老板) => TOOL_MAP.get("list_channels")!.run(args, { ...ctx(), userId: u });

  it("按签约额排：签约最多的旧渠道排第一，不被「最近建档 50 个」截掉；带有签约渠道总数", async () => {
    const r = await 列({ sortBy: "签约额" });
    const 行 = (r.data as { 名称: string; 这条链的签约额: unknown; 合计行?: boolean }[]).filter((x) => !x.合计行); // 合计行（T-0703）不算渠道个数
    expect(行[0].名称).toBe("渠道旧签");
    expect(String(行[0].这条链的签约额)).toContain("9,999");
    expect(行.length).toBeLessThanOrEqual(50);
    expect(r.summary).toContain("有签约的渠道共 3 个");
    expect(r.summary).toContain("共 59 个");
  });
  it("没传排序、渠道超过 50：不装作列全了，说清共多少、有签约几个", async () => {
    const r = await 列({});
    expect(r.summary).toContain("共 59 个");
    expect(r.summary).toContain("有签约的渠道共 3 个");
    expect(r.summary).toContain("sortBy");
  });
  it("非管理员（渠道运营）：list_channels 按签约排 与 query_metric 各渠道签约金额 逐渠道一致", async () => {
    const 员 = (await prisma.user.create({ data: { email: "m2", name: "员二", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 员, bizRole: "sales_mgr" } });
    const r = await 列({ sortBy: "签约额" }, 员);
    const 指标 = (await TOOL_MAP.get("query_metric")!.run({ metric: "contract_amount", groupBy: "channel" }, { ...ctx(), userId: 员 })).data as { rows: { label: string; value: number }[] };
    const 行 = r.data as { 名称: string; 这条链的签约额: unknown }[];
    for (const m of 指标.rows) {
      const 名 = m.label.replace(/（.*）$/, "");
      expect(String(行.find((c) => c.名称 === 名)?.这条链的签约额)).toContain(数(m.value));
    }
    expect(r.summary).toContain(`有签约的渠道共 ${new Set(指标.rows.map((m) => m.label.replace(/（.*）$/, ""))).size} 个`);
  });
});

describe("T-0642 审后：直连路径端到端（问句 → 意图参数 → 工具）", () => {
  it("渠道超过 50 个、签约在最旧渠道：「哪个渠道签约最多？」直连参数跑出来的答案含该渠道", async () => {
    const 旧 = (await prisma.channel.create({ data: { name: "渠道旧签", channelOwnerId: 老板, createdAt: new Date(1_000) } })).id;
    const c = await prisma.customer.create({ data: { name: "客户旧签一", phone: "13600000001", salesOwnerId: 老板, channelId: 旧 } });
    const p = await prisma.project.create({ data: { name: "旧签一", customerId: c.id, ownerId: 老板, creatorId: 老板, channelId: 旧, phase: "订单", node: "x", amount: 99999, currency: "CNY", signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date(Date.now() - 3600_000) } });
    await prisma.channel.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ name: `新渠道${i}`, channelOwnerId: 老板, createdAt: new Date(Date.now() - 1000 * (i + 1)) })) });
    const 命中 = 认意图("哪个渠道签约最多？");
    expect(命中?.调用[0].name).toBe("list_channels");
    const r = await TOOL_MAP.get("list_channels")!.run(命中!.调用[0].args, ctx());
    const 行 = r.data as { 名称: string }[];
    expect(行[0].名称).toBe("渠道旧签");
    expect(JSON.stringify(行)).toContain("99,999");
  });
});

describe("T-0642 边界：渠道总数 51 / 50 / 0（list_channels 原 take:50 漏渠道的原问法「各渠道签约」）", () => {
  // beforeEach 已有 3 个渠道（甲 / 乙 / 丙）；补到总数 n，其中最旧的「渠道旧签」有签约，其余补的渠道无签约
  const 补到 = async (n: number) => {
    const 旧 = (await prisma.channel.create({ data: { name: "渠道旧签", channelOwnerId: 老板, createdAt: new Date(1_000) } })).id;
    const c = await prisma.customer.create({ data: { name: "客户旧签一", phone: "13500000001", salesOwnerId: 老板, channelId: 旧 } });
    const p = await prisma.project.create({ data: { name: "旧签一", customerId: c.id, ownerId: 老板, creatorId: 老板, channelId: 旧, phase: "订单", node: "x", amount: 88888, currency: "CNY", signDate: new Date(Date.now() - 86_400_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "x", at: new Date(Date.now() - 3600_000) } });
    await prisma.channel.createMany({ data: Array.from({ length: n - 4 }, (_, i) => ({ name: `补渠道${i}`, channelOwnerId: 老板, createdAt: new Date(Date.now() - 1000 * (i + 1)) })) });
    expect(await prisma.channel.count()).toBe(n);
  };
  const 问 = async () => {
    const 命中 = 认意图("哪个渠道签约最多？");
    expect(命中?.调用[0].name, "「哪个渠道签约最多？」应直连 list_channels").toBe("list_channels");
    return TOOL_MAP.get("list_channels")!.run(命中!.调用[0].args, ctx());
  };
  const 名们 = (r: { data: unknown }) => (r.data as { 名称: string; 合计行?: boolean }[]).filter((x) => !x.合计行).map((x) => x.名称); // 合计行（T-0703）不算渠道个数

  it("51 个：不漏最旧的有签约渠道，且声明共 51 个", async () => {
    await 补到(51);
    const r = await 问();
    expect(名们(r), `实际 ${名们(r).length} 行，summary=${r.summary}`).toContain("渠道旧签");
    expect(名们(r).length).toBe(50);
    expect(r.summary).toContain("共 51 个");
    expect(r.summary).toContain("有签约的渠道共 3 个");
  });
  it("刚好 50 个：全列出，不出现「共 N 个」截断提示", async () => {
    await 补到(50);
    const r = await 问();
    expect(名们(r).length).toBe(50);
    expect(名们(r)).toContain("渠道旧签");
    expect(r.summary).not.toContain("共 50 个");
    expect(r.summary).toContain("有签约的渠道共 3 个");
  });
  it("0 个渠道：空列表、有签约 0 个，不报错", async () => {
    await prisma.project.deleteMany(); await prisma.customer.deleteMany(); await prisma.channel.deleteMany();
    const r = await 问();
    expect(名们(r)).toEqual([]);
    expect(r.summary).toContain("0 个渠道");
    expect(r.summary).toContain("有签约的渠道共 0 个");
  });
});
