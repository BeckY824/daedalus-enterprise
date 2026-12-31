/**
 * E-846 创建人只读视图：AI 查询（query_records、query_metric）不把「只因创建人才看得到」的项目的钱和合同状态给出去。
 * 创建人（市场成员）建了项目、转给销售乙：项目表钱 / 合同状态置空、不许拿它们筛 / 排 / 分组、订单金额合计不含、回款表不出、签约金额不含。
 */
import { 去编号 } from "./helpers/strip-ids";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string };
let 市场: 人, 乙: 人, 经理: 人;
let 客户id: string;

async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
  );
type 数据 = { 结果?: Record<string, unknown>[]; 总数?: number; 分组?: Record<string, unknown>[]; 订单金额合计?: Record<string, number>; error?: string };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  市场 = await 造人("mk", "市场甲");
  乙 = await 造人("yi", "乙");
  经理 = await 造人("mgr", "经理");
  await prisma.entMember.createMany({
    data: [
      { userId: 市场.id, bizRole: "marketing_mgr" },
      { userId: 经理.id, bizRole: "sales_mgr" },
      { userId: 乙.id, bizRole: "sales", managerId: 经理.id },
    ],
  });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
  客户id = (await prisma.customer.create({ data: { name: "客户一", phone: "13900000001", salesOwnerId: 乙.id } })).id;
  const 建 = (名: string, ownerId: string, 钱: number, 状态: string) =>
    prisma.project.create({
      data: { name: 名, customerId: 客户id, ownerId, creatorId: 市场.id, phase: "订单", node: "合同签订", currency: "CNY", amount: 钱, contractAmount: 钱, contractStatus: 状态 } as never,
    });
  // 项目甲：市场建、转给乙（创建人只读）；项目乙：市场建、自己负责
  const 甲 = await 建("转出的项目", 乙.id, 5000, "已生效");
  await prisma.project.update({ where: { id: 甲.id }, data: { invoiced: true, invoicedAt: new Date(0), invoicedById: 乙.id } });
  await 建("自己的项目", 市场.id, 300, "已生效");
  await prisma.entProjectPayment.create({ data: { projectId: 甲.id, paidAt: new Date(), currency: "CNY", amount: 1000, userId: 乙.id } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("query_records：创建人只读的项目不给钱和合同状态", () => {
  it("项目表：转出项目钱 / 合同状态为空，自己负责的照给；订单金额合计不含转出的", async () => {
    const r = await 跑("query_records", { 表: "项目", 取: 20 }, 市场);
    const d = r.data as 数据;
    const 转 = d.结果!.find((x) => x["项目名称"] === "转出的项目")!;
    const 自 = d.结果!.find((x) => x["项目名称"] === "自己的项目")!;
    expect(转).toBeTruthy();
    for (const k of ["商机金额", "合同金额", "合同状态"]) expect(String(转[k])).toMatch(/看不到/); // T-0632：标记不是 null
    expect(String(转["是否已开票"])).toMatch(/看不到/); // E-1122：已开票同钱一样不给创建人
    expect(String(转["勾已开票的时间"])).toMatch(/看不到/);
    expect(自["合同金额"]).toBe(300);
    expect(自["合同状态"]).toBe("已生效");
    expect(JSON.stringify(d.订单金额合计)).not.toContain("5300");
    expect(d.订单金额合计?.CNY).toBe(300);
  });

  it("按合同金额 / 合同状态筛、分组：转出的被排除在外，不拿钱试出来", async () => {
    const 筛 = await 跑("query_records", { 表: "项目", 条件: [{ 字段: "合同金额", 运算: "大于", 值: 1000 }] }, 市场);
    expect((筛.data as 数据).总数).toBe(0);
    const 组 = await 跑("query_records", { 表: "项目", 分组: "合同状态" }, 市场);
    const 条数 = ((组.data as 数据).分组 ?? []).reduce((n, g) => n + (g["条数"] as number), 0);
    expect(条数).toBe(1);
  });

  it("回款表：转出项目的回款不出", async () => {
    const r = await 跑("query_records", { 表: "项目回款" }, 市场);
    expect((r.data as 数据).总数 ?? 0).toBe(0);
  });

  it("项目负责人乙自己查：钱照给、回款照出", async () => {
    const r = await 跑("query_records", { 表: "项目", 取: 20 }, 乙);
    const 转 = (r.data as 数据).结果!.find((x) => x["项目名称"] === "转出的项目")!;
    expect(转["合同金额"]).toBe(5000);
    expect(转["是否已开票"]).toBe(true);
    const 回 = await 跑("query_records", { 表: "项目回款" }, 乙);
    expect((回.data as 数据).总数).toBe(1);
  });

  it("query_metric 签约金额：不含只因创建人看得到的项目（负责人乙自己照算）", async () => {
    for (const 名 of ["转出的项目", "自己的项目"]) {
      const p = (await prisma.project.findFirst({ where: { name: 名 } }))!;
      await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", userId: 乙.id } as never });
    }
    const 查 = (me: 人) => 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null }, me);
    expect(去编号((await 查(市场)).data)).not.toContain("5000");
    expect(JSON.stringify((await 查(乙)).data)).toMatch(/"value":5\d00/);
  });
});
