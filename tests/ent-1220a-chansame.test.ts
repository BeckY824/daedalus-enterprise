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
