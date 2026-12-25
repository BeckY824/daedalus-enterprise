/**
 * 金额第二刀 审后：导入撤回（客户导入批次撤销）不删名下项目带已确认回款的客户（1215A-29，拦彻底删入口逐个核）。
 * 没确认过的照旧能撤。测试数据都是编的，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null as string | null }, 企业版: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 执行导入, 撤销批次 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 有已确认回款话 } from "@/lib/enterprise/confirmed-payment-guard";

const T0 = 1_900_000_000_000;
const 表头 = ["姓名", "手机号", "备注"];
const 方案 = async (数据: string[][]) => ({ 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" as const });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.企业版 = true;
  const 老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
});
afterAll(async () => { await prisma.$disconnect(); });

describe("导入撤回：名下项目有已确认回款的客户不删", () => {
  it("两位新建客户，一位名下项目有已确认回款：撤回只删没确认的那位，另一位留下并写明；没确认过的照旧能撤", async () => {
    const r = await 执行导入(await 方案([["编造甲", "13800000011", ""], ["编造乙", "13800000012", ""]]), "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    const 甲 = await prisma.customer.findFirstOrThrow({ where: { name: "编造甲" } });
    const p = await prisma.project.create({ data: { name: "编造订单", customerId: 甲.id, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "订单", node: "生产备货" } });
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(T0), amount: 100, currency: "CNY", confirmedAt: new Date(T0), confirmedById: mocks.user.id } });
    // 项目是导入之后另建的：为了只测回款这一道，把客户的更新时刻放回导入写完那一刻
    const 行 = await prisma.importRow.findFirstOrThrow({ where: { customerId: 甲.id } });
    await prisma.customer.update({ where: { id: 甲.id }, data: { updatedAt: 行.writtenAt ?? 甲.updatedAt } });
    const 撤 = await 撤销批次(r.batchId);
    expect(JSON.stringify(撤)).toContain(有已确认回款话);
    expect(await prisma.customer.count({ where: { name: "编造甲" } })).toBe(1);
    expect(await prisma.customer.count({ where: { name: "编造乙" } })).toBe(0);
    expect(await prisma.entProjectPayment.count({ where: { projectId: p.id } })).toBe(1);
  });

  it("名下项目只记过项目进程、没有沟通：撤回不删这位，写明有跟进了（T-0727）", async () => {
    const r = await 执行导入(await 方案([["编造丙", "13800000013", ""]]), "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    const 丙 = await prisma.customer.findFirstOrThrow({ where: { name: "编造丙" } });
    const p = await prisma.project.create({ data: { name: "编造项目", customerId: 丙.id, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "线索", node: "线索验证" } });
    await prisma.entProjectNote.create({ data: { projectId: p.id, ownerId: mocks.user.id, kind: "准备", content: "编造：整理报价资料", node: "线索验证", occurredAt: new Date(T0) } });
    const 行 = await prisma.importRow.findFirstOrThrow({ where: { customerId: 丙.id } });
    await prisma.customer.update({ where: { id: 丙.id }, data: { updatedAt: 行.writtenAt ?? 丙.updatedAt } });
    expect(JSON.stringify(await 撤销批次(r.batchId))).toContain("名下已经有跟进记录或商机了");
    expect(await prisma.entProjectNote.count({ where: { projectId: p.id } })).toBe(1);
  });
});
