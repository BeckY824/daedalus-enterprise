/**
 * 订单阶段结局为「异常状态」的单不进金额合计（客户 E-666）：看板订单列留着（数量照旧含）、金额合计和「含待核 N 单」剔掉；
 * 数据页订单阶段金额 / 成功交付、渠道统计累计成交也不含。数据全是编的。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 异常不计金额说明 } from "@/lib/project-core/amount-pending-words";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人;
let 渠道id = "";

const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

describe("异常状态的单不计入金额合计", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    const u = await prisma.user.create({ data: { email: "dir@x", name: "测试管", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    管 = { id: u.id, name: "测试管", email: "dir@x", role: "ADMIN", title: "", avatar: null };
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    渠道id = (await prisma.channel.create({ data: { name: "渠道乙|官方", attr: "公域引流", platform: "抖音", channelOwnerId: 管.id } })).id;
    const 客户id = (await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000002", salesOwnerId: 管.id, channelId: 渠道id } })).id;
    const 建 = (名: string, o: Record<string, unknown>) => prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 管.id, creatorId: 管.id, channelId: 渠道id, currency: "CNY", ...o } as never });
    await 建("正常订单", { phase: "订单", node: "生产备货", amount: 1000 });
    await 建("异常待核订单", { phase: "订单", node: "生产备货", result: "异常状态", closedAt: new Date(), amount: 8000, amountPending: true });
    await 建("异常订单", { phase: "订单", node: "生产备货", result: "异常状态", closedAt: new Date(), amount: 500 });
  });

  for (const 模式 of ["每列取数", "全部分页"] as const) {
    it(`看板列头（${模式}）：数量含 3 单、金额只算正常那单、不含异常的待核、异常单数 2`, async () => {
      const d = await 以(管, () => 读项目列表(管, {}, 公海超时收回, undefined, 模式 === "每列取数" ? { 每列: true, 要列表页: false } : undefined));
      const 列 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, 模式 === "每列取数" ? d.每列 : undefined);
      const 备货 = 列.find((c) => c.列 === "生产备货")!;
      expect(备货.数).toBe(3);
      expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 1000 }]);
      expect(备货.待核数).toBe(0);
      expect(备货.异常单数).toBe(2);
      expect(异常不计金额说明).toBe("异常状态的单不计入金额合计");
    });
  }

  it("看板（直接传行、不给全部）：同口径", () => {
    const 行 = [
      { id: "a", phase: "订单", node: "生产备货", result: null, amount: 1000, currency: "CNY", updatedAt: "2026-01-01" },
      { id: "b", phase: "订单", node: "生产备货", result: "异常状态", amount: 8000, currency: "CNY", updatedAt: "2026-01-02", amountPending: true },
    ] as never[];
    const 备货 = 看板分列(行, 字典of(true)).find((c) => c.列 === "生产备货")!;
    expect(备货).toMatchObject({ 数: 2, 待核数: 0, 异常单数: 1 });
    expect(备货.合计).toEqual([{ 币种: "CNY", 合计: 1000 }]);
  });

  it("数据页订单阶段金额不含异常；渠道统计累计成交不含异常", async () => {
    const 现 = await 以(管, () => 项目现在("CNY"));
    expect(现.阶段.find((p) => p.phase === "订单")).toMatchObject({ count: 1, amount: 1000 });
    // 放回公海的异常单另给数：卡上减掉，和点进去的名单对得上
    expect(现.异常在公海).toBe(0);
    const 异 = await prisma.project.findFirstOrThrow({ where: { name: "异常订单" } });
    await prisma.project.update({ where: { id: 异.id }, data: { ownerId: "", pooledAt: 异.closedAt } });
    const 后 = await 以(管, () => 项目现在("CNY"));
    expect(后.异常在公海).toBe(1);
    expect(后.结局.find((r) => r.result === "异常状态")?.count).toBe(现.结局.find((r) => r.result === "异常状态")?.count);
    const 统 = await 以(管, () => 读渠道统计([{ id: 渠道id, createdAt: new Date("2020-01-01"), endDate: null }], new Date()));
    expect(统[渠道id].累计成交).toEqual([{ 币种: "CNY", 合计: 1000 }]);
    expect(统[渠道id].累计成交待核).toBeUndefined();
  });
});
