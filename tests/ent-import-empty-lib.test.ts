/**
 * 9.2A 空库导入阶段 2：
 *   空库从试跑到撤回，业务行为回到 0，占位账号 / 默认字典 / 编号计数 / 批次 / 回收区 / 审计留下。
 *   已有成员、字典、渠道的样例：全量和同步的落库计划逐行相同，只多提醒；同步批写一批不被新判断拦住。
 *   只有全称的客户表照样能导（认人三列都没有时只提醒）。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体, 待写 } from "@/lib/enterprise-import/types";

function 表(名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 {
  return { 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
}

const 我 = { id: "dir-1", name: "总管甲" };

async function 业务行() {
  return {
    客户: await prisma.customer.count(),
    联系人: await prisma.contact.count(),
    项目: await prisma.project.count(),
    商机: await prisma.opportunity.count(),
    跟进: await prisma.followUp.count(),
    线索: await prisma.lead.count(),
    公海: await prisma.customerPool.count(),
    对照: await prisma.entExternalRef.count(),
  };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 我.id, email: "dir@x", name: 我.name, role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("空库导入", () => {
  const 客户表 = () =>
    表("客户.xlsx", "customer", ["客户全称", "手机号码", "客户负责人", "客户类型", "客户来源"], [
      ["虚构远帆公司", "13800000021", "没有这个人", "意向客户", "某次展会"],
    ]);
  const 项目表 = () =>
    表("商机.xlsx", "opportunity", ["客户名称", "商机名称", "商机阶段"], [
      ["虚构远帆公司", "首单样品", "潜客培育"],
    ]);

  it("试跑、正式导入、整批撤回：业务行为回到 0，允许留下的还在", async () => {
    const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 项目表()], 建议器: null });
    const 话 = 报告.提醒.join("\n");
    expect(话).toContain("「意向客户」1 条");
    expect(话).toContain("建好同名渠道（含子渠道）");
    expect(话).not.toMatch(/候选为空|还没有能当负责人/);
    expect(话).not.toContain("按「全称」认同一家");
    expect(报告.问题.filter((p) => p.说明.includes("客户类型「意向客户」"))).toEqual([]);
    expect(报告.预演?.合计.新建).toBeGreaterThan(0);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.user.findUnique({ where: { email: 无负责人占位邮箱 } })).toBeNull();
    expect(await prisma.entDictItem.count()).toBeGreaterThan(0);

    await 定这批业务线(批次Id, "内贸");
    const 写 = await 写一批(批次Id, 我);
    expect(写).toMatchObject({ 完了: true, 失败: 0 });
    const 占位 = await prisma.user.findUniqueOrThrow({ where: { email: 无负责人占位邮箱 } });
    expect(占位.active).toBe(false);
    const 客户 = await prisma.customer.findFirstOrThrow({ where: { name: "虚构远帆公司" } });
    expect(客户.salesOwnerId).toBe(占位.id);
    expect(客户.customerType ?? null).toBeNull();
    expect(客户.remark ?? "").toContain("来源：某次展会");
    expect(await prisma.customerPool.count()).toBe(1);
    expect(await prisma.project.count()).toBe(1);

    const 撤 = await 撤回一批(批次Id, 我);
    expect(撤).toMatchObject({ 状态: "reverted", 完了: true });
    expect(await 业务行()).toEqual({ 客户: 0, 联系人: 0, 项目: 0, 商机: 0, 跟进: 0, 线索: 0, 公海: 0, 对照: 0 });
    expect(await prisma.user.findUnique({ where: { email: 无负责人占位邮箱 } })).not.toBeNull();
    expect(await prisma.entDictItem.count()).toBeGreaterThan(0);
    expect((await prisma.customerNoSeq.findUnique({ where: { id: 1 } }))?.n).toBeGreaterThan(0);
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).status).toBe("reverted");
    expect(await prisma.entTrash.count({ where: { batchId: 批次Id } })).toBeGreaterThan(0);
    expect(await prisma.auditLog.count({ where: { action: "ent-revert", entityId: 批次Id } })).toBeGreaterThan(0);
    expect(await prisma.channel.count()).toBe(0);

    const 再 = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 项目表()], 建议器: null });
    expect(再.报告.合计.待写).toBeGreaterThan(0);
    expect(await prisma.customer.count()).toBe(0);
  });
});

describe("c2 不变性", () => {
  const 销售 = "sales-1";
  const 渠道 = "ch-1";
  const 客户头 = ["记录ID", "客户全称", "手机号码", "客户负责人", "客户类型", "客户来源"];
  const 客户行 = [
    ["C1", "虚构新客户甲", "13800000041", "销售甲", "一般客户", "虚构渠道甲"],
    ["C2", "虚构新客户乙", "13800000042", "销售甲", "意向客户", "虚构渠道甲"],
    ["C3", "虚构新客户丙", "13800000043", "销售甲", "成交客户", "虚构渠道甲"],
    ["C4", "虚构新客户丁", "13800000044", "销售甲", "新客户", "虚构渠道甲"],
    ["C5", "虚构新客户戊", "13800000045", "销售甲", "终端客户", "虚构渠道甲"],
  ];
  const 客户表 = () => 表("客户.xlsx", "customer", 客户头, 客户行);

  beforeEach(async () => {
    await prisma.user.create({ data: { id: 销售, email: "s@x", name: "销售甲", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 销售, bizRole: "sales" } });
    await prisma.channel.create({ data: { id: 渠道, name: "虚构渠道甲|线上", platform: "虚构渠道甲", channelOwnerId: 销售 } });
    await prisma.customer.create({ data: { id: "old-1", name: "虚构老客户", phone: "", salesOwnerId: 销售 } });
  });

  it("已有数据的样例：全量和同步的落库计划逐行相同，只多汇总提醒", async () => {
    const 全 = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表()], 建议器: null });
    const 同 = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表()], 建议器: null, 类型: "sync" });
    const 取计划 = async (id: string) => JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).plan!) as 待写[];
    const 全计划 = await 取计划(全.批次Id);
    expect(await 取计划(同.批次Id)).toEqual(全计划);

    const 行 = (id: string) => 全计划.find((w) => w.外部ID === id);
    for (const id of ["C1", "C2", "C3", "C4"]) {
      expect(行(id)?.值.customerType).toBeUndefined();
      expect(String(行(id)?.值.remark ?? "")).not.toContain("客户类型");
      expect(行(id)?.值.channelId).toBe(渠道);
      expect(行(id)?.值.salesOwnerId).toBe(销售);
    }
    expect(行("C2")?.值.level).toBe("B");
    expect(行("C5")?.值.customerType).toBe("专业运营商");
    expect(行("C5")?.值.channelId).toBe(渠道);
    expect(全.报告.问题.filter((p) => /客户类型「(一般客户|意向客户|成交客户|新客户)」/.test(p.说明))).toEqual([]);
    const 句 = 全.报告.提醒.find((s) => s.startsWith("客户类型对照里留空"));
    expect(句).toBe("客户类型对照里留空的有「一般客户」1 条、「意向客户」1 条、「成交客户」1 条、「新客户」1 条：按现有对照不落类型、不进备注。若这些词是真类型，先在字典里建好、改对照后再试跑");
    expect(全.报告.提醒.join("\n")).not.toContain("库里还没有渠道");
    expect(全.报告.提醒.join("\n")).not.toContain("按「全称」认同一家");

    const 写 = await 写一批(同.批次Id, 我);
    expect(写).toMatchObject({ 完了: true, 失败: 0 });
    expect(await prisma.customer.count({ where: { name: { startsWith: "虚构新客户" } } })).toBe(5);
  });

  it("只有全称的客户表：同步批照写，不被新判断拒绝", async () => {
    const 只有全称 = () => 表("客户.xlsx", "customer", ["客户全称", "客户负责人"], [["虚构只有全称", "销售甲"]]);
    const 全 = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [只有全称()], 建议器: null });
    const 同 = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [只有全称()], 建议器: null, 类型: "sync" });
    expect(全.报告.提醒.join("\n")).toContain("按「全称」认同一家");
    expect(同.报告.提醒.join("\n")).toContain("按「全称」认同一家");
    const 取 = async (id: string) => (await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).plan;
    expect(await 取(同.批次Id)).toBe(await 取(全.批次Id));
    await 定这批业务线(全.批次Id, "内贸");
    expect(await 写一批(全.批次Id, 我)).toMatchObject({ 完了: true, 失败: 0 });
    expect(await 写一批(同.批次Id, 我)).toMatchObject({ 完了: true, 失败: 0 });
  });
});
