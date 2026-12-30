/**
 * 264-3：沟通数一种截法——挂了项目的按项目建档日，没挂的按客户建档日。
 * 老客户在起算日后开新项目：项目里的沟通算；老客户没挂项目的沟通不算。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 最近几周 } from "@/packs/board/lib/eff-talk";
import { 有效沟通of } from "@/packs/board/lib/eff-talk-db";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 统计起算key, 统计起算沟通条件 } from "@/lib/enterprise/stats-start";
import { beijingDay } from "@/lib/business-clock";

const 现在 = new Date(1_609_300_800_000);
const 天 = 86_400_000;
const 前 = (n: number) => new Date(现在.getTime() - n * 天);

beforeEach(async () => {
  await resetDb();
  清首页缓存();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: "u_boss", name: "老板", email: "b@t", password: "x", title: "" } });
  await prisma.user.create({ data: { id: "u_s", name: "乙", email: "s@t", password: "x", title: "" } });
  await prisma.entMember.create({ data: { userId: "u_boss", bizRole: "director" } });
  await prisma.entMember.create({ data: { userId: "u_s", bizRole: "sales", managerId: "u_boss" } });
  // 老客户（起算日以前建档）在起算日后开新项目；沟通：挂项目的 1 条、没挂项目的 1 条
  const c = await prisma.customer.create({ data: { name: "老客户", phone: "13913000001", salesOwnerId: "u_s", createdAt: 前(400) } });
  const p = await prisma.project.create({ data: { name: "新项目", customerId: c.id, ownerId: "u_s", creatorId: "u_s", phase: "线索", node: "潜客培育", createdAt: 前(10) } });
  const 周 = 最近几周(现在, 1)[0];
  const 记 = (内容: string) => prisma.followUp.create({ data: { type: "PHONE", title: "沟通", content: 内容, customerId: c.id, ownerId: "u_s", occurredAt: new Date(周.始.getTime() + 3_600_000) } });
  const 挂 = await 记("挂项目的沟通");
  await prisma.followUpProject.create({ data: { followUpId: 挂.id, projectId: p.id, node: "潜客培育" } });
  await 记("没挂项目的沟通");
  await setSetting(统计起算key, beijingDay(前(100)));
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("沟通一种截法（264-3）", () => {
  it("条件函数：只剩挂了项目的那条", async () => {
    const 条件 = await 统计起算沟通条件();
    expect(await prisma.followUp.count({ where: 条件 })).toBe(1);
  });
  it("「沟通」页签：只数挂项目的", async () => {
    const r = await 复盘沟通of(undefined, { 段: "all" });
    expect(r.总数).toBe(1);
  });
  it("首页 / 有效沟通一档（含超时转走同一张表）：乙这周 1 条", async () => {
    const d = await 有效沟通of(undefined, { 周数: 1, org: await 读组织(), now: 现在 });
    const 乙 = d.人们.find((r) => r.id === "u_s");
    expect(乙?.合计.有效).toBe(1);
  });
});

/** 264-4：钱的明细（提成、开票、结算）不按起算日截，和项目名单一样全列；守卫里登记理由，不能悄悄接上起算条件 */
describe("钱的明细不截（264-4）", () => {
  const 钱的明细不截: Record<string, string> = {
    "src/packs/finance/lib/commission-db.ts": "提成明细：钱的逐笔记录，和项目名单一样全列，不按起算日截",
    "src/packs/finance/lib/invoice-list.ts": "开票明细：钱的逐笔记录，全列，不截",
    "src/app/(app)/invoicing/page.tsx": "开票页：钱的明细，全列，不截",
    "src/packs/finance/ui/projects/id/ProjectSettle.tsx": "结算页：钱的明细，全列，不截",
  };
  for (const [p, 理由] of Object.entries(钱的明细不截)) {
    it(`${p}：${理由.slice(0, 4)}没接起算条件`, async () => {
      const { readFileSync } = await import("node:fs");
      expect(理由.length).toBeGreaterThanOrEqual(8);
      expect(/统计起算(客户|沟通)?条件\(|投入起算条件读\(/.test(readFileSync(p, "utf8"))).toBe(false);
    });
  }
});

describe("文案（264-6）", () => {
  it("任务页签小字写「更早的到计划页看」，其他页签仍写项目页", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { default: 小字 } = await import("@/packs/board/ui/overview/SinceNote");
    expect(renderToStaticMarkup(小字({ 日: "d", 去: "计划页" }) as never)).toContain("更早的到计划页看");
    expect(renderToStaticMarkup(小字({ 日: "d" }) as never)).toContain("更早的到项目页看");
    const { readFileSync } = await import("node:fs");
    const 页 = readFileSync("src/app/(app)/overview/page.tsx", "utf8");
    expect((页.match(/去="计划页"/g) ?? []).length).toBe(2);
  });
  it("设置页确认框与试算失败提示", async () => {
    const { readFileSync } = await import("node:fs");
    const 源 = readFileSync("src/app/(app)/settings/StatsStartRow.tsx", "utf8");
    expect(源).toContain("项目、客户名单和导出不截");
    expect(源).not.toContain("名单、导出不截");
    expect(源).toContain("提成、开票、结算不受影响"); // 275
    expect(源).toMatch(/试算统计起算\(日\)[\s\S]*catch \(e\)[\s\S]*动作出错话\(e,/);
  });
});
