/**
 * T-0445 审后：恢复导入批次时，联系人主客户的挂靠行不能漏。
 * 旧快照（没拍挂靠行）恢复后也要有主客户那一行；快照里已经带了的不重复；每位联系人在主客户上恰好一行。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: "tester-id", name: "测试员", role: "ADMIN" }), getCurrentUser: async () => ({ id: "tester-id", name: "测试员", role: "ADMIN" }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";
import { 撤回一段, 恢复一段 } from "@/app/(app)/settings/enterprise-import-actions";

const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 我 = { id: "tester-id", name: "测试员" };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

const 撤了再恢复 = async (改快照: (data: Record<string, unknown>) => Record<string, unknown>) => {
  const { 批次Id } = await 试跑({
    来源: "excel", 用户Id: 我.id, 建议器: null,
    表: [
      表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "测试甲公司", "13800000001", "张伟"]]),
      表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "职位", "手机"], [["P1", "C1", "测试联系人", "采购", "13700000001"]]),
    ],
  });
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  expect((await 撤回一批(批次Id, 我)).状态).toBe("reverted");
  for (const t of await prisma.entTrash.findMany({ where: { batchId: 批次Id, entity: "contact" } })) {
    await prisma.entTrash.update({ where: { id: t.id }, data: { data: JSON.stringify(改快照(JSON.parse(String(t.data)))) } });
  }
  vi.stubEnv("CRM_ENTERPRISE", "1"); // 导入走通用路径，恢复时才是企业版（挂靠行只在企业版写）
  expect((await 恢复一批(批次Id, 我)).状态).toBe("done");
  const p = await prisma.contact.findFirstOrThrow({ where: { name: "测试联系人" } });
  return { p, 行: await prisma.contactCustomer.findMany({ where: { contactId: p.id } }) };
};

describe("恢复导入批次的联系人挂靠行", () => {
  it("旧快照没有挂靠行：恢复后补上主客户那一行", async () => {
    const { p, 行 } = await 撤了再恢复((d) => { delete d.customerLinks; return d; });
    expect(行.map((x) => x.customerId)).toEqual([p.customerId]);
  });
  it("快照里已带主客户的挂靠行：不重复", async () => {
    const { p, 行 } = await 撤了再恢复((d) => ({ ...d, customerLinks: [{ customerId: d.customerId, note: null }] }));
    expect(行.map((x) => x.customerId)).toEqual([p.customerId]);
  });
});
describe("导入撤回与恢复：带星原名照搬（T-1099）", () => {
  it("撤回、恢复都成功，名字原样", async () => {
    const { 批次Id } = await 试跑({
      来源: "excel", 用户Id: 我.id, 建议器: null,
      表: [
        表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "星公司138****0001", "13800000001", "张伟"]]),
        表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "职位", "手机"], [["P1", "C1", "王经理139****0002", "采购", "13700000001"]]),
      ],
    });
    expect((await 写一批(批次Id, 我)).完了).toBe(true);
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } }); // 导入只给总管理
    expect(await 撤回一段(批次Id)).toMatchObject({ 状态: "reverted" });
    expect(await 恢复一段(批次Id)).toMatchObject({ 状态: "done" });
    expect((await prisma.contact.findFirstOrThrow()).name).toBe("王经理139****0002");
  });
});
