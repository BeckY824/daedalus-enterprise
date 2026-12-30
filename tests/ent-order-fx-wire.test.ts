/**
 * 赢单日汇率接线（1217A-223 第 1 条）：从「改节点」推进到订单，事务提交后触发补取；
 * 同阶段换节点、退出订单、没变化、被拒的推进都不触发。补取本身另见 ent-order-fx.test.ts。数据全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 补 = vi.hoisted(() => ({ fn: (_id: string): Promise<void> => Promise.resolve() }));
vi.mock("@/packs/finance/lib/order-fx-db", async (原) => ({ ...(await 原<object>()), 进订单补取: (id: string) => 补.fn(id) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改节点 } from "@/lib/project/db";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";

type 人 = { id: string; role: string };
let 总管: 人, 乙: 人, 客户: string;
const 建人 = async (email: string, role: string): Promise<人> => ({ id: (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id, role });
const 建项目 = async (phase: string, node: string) =>
  (await prisma.project.create({ data: { name: "编造订单", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase, node, amount: 1000, currency: "CNY", contractAmount: 1000, contractCurrency: "USD" } })).id;
const 推 = (id: string, phase: string, node: string) => 以谁的身份(总管.id, () => 改节点(总管, id, { phase, node }, undefined, phase === "订单" ? { 签约日期: "2001-06-02" } : undefined));
let 调用: string[];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  清能力缓存();
  await 写能力开关("finance-mgmt", true); await 写能力开关("payment-fx", true);
  调用 = [];
  补.fn = async (id) => { 调用.push(id); };
  总管 = await 建人("dir", "ADMIN");
  乙 = await 建人("yi", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 总管.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 乙.id } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("推进节点到订单 → 触发赢单日汇率补取", () => {
  it("商机最后一个节点推到订单：登记外币行，且补取恰好触发一次（带项目 id），不等补取结果", async () => {
    const id = await 建项目("商机", "首款到账");
    let 放行: () => void = () => {};
    补.fn = (x) => { 调用.push(x); return new Promise<void>((r) => { 放行 = r; }); };
    expect(await 推(id, "订单", "生产备货")).toMatchObject({ ok: true, 变了: true });
    expect(调用).toEqual([id]);
    expect((await prisma.entProjectFx.findMany({ where: { projectId: id } })).map((x) => x.currency)).toContain("USD");
    放行();
  });
  it("订单里换节点、没变化：不触发", async () => {
    const id = await 建项目("订单", "生产备货");
    expect(await 推(id, "订单", "生产备货")).toMatchObject({ ok: true, 变了: false });
    expect(await 推(id, "订单", "物流运输")).toMatchObject({ ok: true, 变了: true });
    expect(调用).toEqual([]);
  });
  it("推进被拒（跳节点）：不触发，项目不动", async () => {
    const id = await 建项目("商机", "方案敲定");
    expect(await 推(id, "订单", "生产备货")).toMatchObject({ ok: false });
    expect(调用).toEqual([]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).phase).toBe("商机");
  });
});
