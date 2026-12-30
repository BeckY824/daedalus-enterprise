/**
 * T-1388：客户在别条业务线公海、项目自己不在公海时，X³ 问回款不带它（合计、分项、条数、名字、金额）。
 * 两条线真实造数、不打桩；样本全编造。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { 回款合计 } from "@/packs/finance/lib/agent/payment-totals";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 人: Record<string, { id: string; name: string }> = {};
const 时 = (d: number) => new Date(北京时刻("2000-01-01 08:00").getTime() + d * 86400000);
let 号 = 0;

/** 项目都不在公海，负责人是内贸销售；客户按参数定业务线、进不进公海、归谁 */
async function 造(name: string, 客: string, 款: number, o: { 线: string; 公海?: boolean; 客户归?: string; 负责?: string }) {
  const c = await prisma.customer.create({ data: { name: 客, phone: `1390000${String(++号).padStart(4, "0")}`, bizLine: o.线, salesOwnerId: 人[o.客户归 ?? "boss"].id } });
  if (o.公海) await prisma.customerPool.create({ data: { customerId: c.id } });
  const p = await prisma.project.create({ data: { name, customerId: c.id, ownerId: 人[o.负责 ?? "in"].id, creatorId: 人[o.负责 ?? "in"].id, phase: "订单", node: "生产备货", amount: 90000, currency: "CNY" } as never });
  const 款行 = await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 款, currency: "CNY", paidAt: 时(100), userId: 人.in.id } as never });
  return { projectId: p.id, paymentId: 款行.id };
}

const 查 = async (who: string, 条件: [string, string][] = []) => {
  invalidateSettingsCache(); 忘掉企业版范围();
  const u = 人[who];
  const r = await 以谁的身份(u.id, () => TOOLS.find((t) => t.name === "query_records")!.run(
    { 表: "项目回款", 条件: 条件.map(([字段, 值]) => ({ 字段, 运算: "包含", 值 })) },
    { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0 } as never));
  const d = r.data as { 总数: number; 回款合计?: { 已回款?: string; 对上的项目?: string }; 各项目回款?: unknown[]; 没对上项目?: string };
  return { d, 文: JSON.stringify(r.data) };
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [k, bizRole, role, line] of [["in", "sales", "SALES", "内贸"], ["out", "sales", "SALES", "外贸"], ["peer", "sales", "SALES", "内贸"], ["boss", "director", "ADMIN", null]] as const) {
    const u = await prisma.user.create({ data: { email: k, name: `测试${k}`, title: "员", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
    人[k] = { id: u.id, name: u.name };
  }
  await prisma.entMember.update({ where: { userId: 人.peer.id }, data: { managerId: 人.in.id } }); // 别人负责的单，提问人是上级、看得到
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("enterprise.pool_by_line.on", true);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("客户在别线公海、项目不在公海", () => {
  beforeEach(async () => {
    await 造("榆木别线单", "编造别线公司", 4321, { 线: "外贸", 公海: true, 客户归: "out", 负责: "peer" });
    await 造("榆木本线单", "编造本线公司", 1000, { 线: "内贸", 公海: true });
    await 造("榆木自有单", "编造自有公司", 20, { 线: "内贸", 客户归: "in" });
  });

  it("别线销售问回款：合计、条数都不含它，名字和金额不出", async () => {
    const { d, 文 } = await 查("in");
    expect([d.总数, d.回款合计?.已回款]).toEqual([2, expect.stringContaining("1,020")]);
    expect(文).not.toMatch(/别线单|别线公司|4,?321|5,?341/);
  });

  it("按项目名问到几个：分项和那句话都不含它", async () => {
    const { d, 文 } = await 查("in", [["项目名称", "榆木"]]);
    expect([d.总数, d.各项目回款?.length]).toEqual([2, 2]);
    expect(文).not.toMatch(/别线单|别线公司|4,?321|5,?341/);
  });

  it.each([["客户名称", "编造别线公司"], ["项目名称", "榆木别线单"]])("按%s问它：不出数，话和没对上一样", async (字段, 值) => {
    const { d, 文 } = await 查("in", [[字段, 值]]);
    expect([d.总数, d.回款合计, d.各项目回款, d.没对上项目]).toEqual([0, undefined, undefined, (await 查("in", [[字段, "编造不存在的"]])).d.没对上项目]);
    expect(d.没对上项目).toContain("没有对上您看得到的项目");
    expect(文).not.toMatch(/4,?321/);
  });

  it("程序直答那条取数（不按可见范围收时）也不含别人负责的", async () => {
    invalidateSettingsCache(); 忘掉企业版范围();
    const id = 人.in.id;
    const d = await 以谁的身份(id, async () => 回款合计({}, "CNY", await 开AI口(id), new Map(), id));
    expect(JSON.stringify(d)).toContain("1,020");
    expect(JSON.stringify(d)).not.toMatch(/4,?321|5,?341/);
  });

  it("本线公海客户、自己的客户照旧", async () => {
    expect((await 查("in", [["客户名称", "编造本线公司"]])).d.回款合计?.已回款).toContain("1,000");
    expect((await 查("in", [["客户名称", "编造自有公司"]])).d.回款合计?.已回款).toContain("20");
  });

  it("别线公海客户、项目归本人：合计、条数、分项、「我的回款」一致，退款照减、明细照列", async () => {
    await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); // 退款要财务板块开着
    const 我的 = await 造("榆木我的别线单", "编造另一别线公司", 300, { 线: "外贸", 公海: true, 客户归: "out" });
    await prisma.entRefund.create({ data: { ...我的, kind: "退多付", byUserId: 人.in.id, amount: 7, currency: "CNY", status: "已确认", refundedAt: 时(101) } as never });
    const 全 = await 查("in");
    expect([全.d.总数, 全.d.回款合计]).toEqual([3, expect.objectContaining({ 到账合计: expect.stringContaining("1,320"), 净回款: expect.stringContaining("1,313") })]);
    expect((全.d as { 退款明细?: unknown[] }).退款明细).toHaveLength(1);
    const 分 = await 查("in", [["项目名称", "榆木"]]);
    expect([分.d.总数, 分.d.各项目回款?.length]).toEqual([3, 3]);
    expect(分.文).toContain("293");
    invalidateSettingsCache(); 忘掉企业版范围();
    const id = 人.in.id;
    const d = await 以谁的身份(id, async () => 回款合计({ project: { is: { ownerId: id } } }, "CNY", await 开AI口(id), new Map(), id));
    expect(d.回款合计).toEqual(expect.objectContaining({ 净回款: expect.stringContaining("1,313") }));
    expect(d.退款明细).toHaveLength(1);
    expect(全.文 + 分.文 + JSON.stringify(d)).not.toMatch(/榆木别线单|编造别线公司|4,?321/);
  });

  it("总管理问：全都算", async () => {
    const { d } = await 查("boss");
    expect([d.总数, d.回款合计?.已回款]).toEqual([3, expect.stringContaining("5,341")]);
  });
});
