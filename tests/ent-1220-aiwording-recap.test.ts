/**
 * T-0632 可改 b：my_recap（回顾签约金额）被遮的单也写「另有 N 项您看不到，没算进来」，口径同 query_metric。
 * 自己名下的单按现行规则不会被遮，所以这里把报表取数的「被遮笔数」替身成 2，只验 my_recap 把它带到说明里。数据全编。
 */
import { afterAll, describe, expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => ({ user: { id: "", name: "测试销售甲", email: "s1@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 态.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/report-run", async (原) => {
  const 模 = await 原<typeof import("@/lib/report-run")>();
  return {
    ...模,
    runQuery: async (spec: { metric: string }, ...rest: unknown[]) => {
      const 出 = await (模.runQuery as (...a: unknown[]) => Promise<unknown>)(spec, ...rest);
      const 组成 = rest[3] as { 金额被遮笔数?: number } | undefined;
      if (spec.metric === "contract_amount" && 组成) 组成.金额被遮笔数 = 2; // 替身：被遮 2 单
      return 出;
    },
  };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";

afterAll(async () => { vi.unstubAllEnvs(); vi.useRealTimers(); await prisma.$disconnect(); });

describe("my_recap 签约金额被遮：写「另有 N 项您看不到」", () => {
  it("data 里有金额看不到的说明，写明不得说成金额为 0", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2000-01-31T12:00:00+08:00"));
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb(); invalidateSettingsCache();
    const u = await prisma.user.create({ data: { email: "s1@x", name: "测试销售甲", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: null } });
    await setSetting("business", { projectMode: true }); invalidateSettingsCache();
    const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000021", salesOwnerId: u.id, createdAt: new Date("1999-12-01T00:00:00+08:00") } });
    const p = await prisma.project.create({ data: { name: "测试项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", amount: 1000, currency: "CNY", signDate: new Date("2000-01-12T00:00:00+08:00"), createdAt: new Date("2000-01-02T00:00:00+08:00") } as never });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: u.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: new Date("2000-01-10T10:00:00+08:00") } });
    态.user = { ...态.user, id: u.id }; 忘掉企业版范围();
    const r = await 以谁的身份(u.id, async () => TOOLS.find((x) => x.name === "my_recap")!.run({ period: "this_month" }, { userId: u.id, userName: u.name, b: await getBusiness(), recordOffset: 0, proposals: [] }));
    const d = r.data as { 金额看不到的说明?: string };
    expect(d.金额看不到的说明).toMatch(/另有 2 项您看不到，没算进来/);
    expect(d.金额看不到的说明).toMatch(/不得说成金额为 0/);
  });
});
