/**
 * 导入时没填分配方式（E-1513 第 7 条，E-1230）：项目照「自拓 / 展会 → 个人自持，否则自动分配」自动填；
 * 客户这一格先留空，挂上项目之后再按名下最早的项目回填。锁住：客户不被导入直接填值、项目不留空。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 我 = { id: "tester-id", name: "测试员" };
const 导 = async (表们: 读出的表[]) => {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  const r = await 只写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
};
const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "分配方式"];
const 商机头 = ["商机ID", "客户ID", "商机名称", "商机阶段", "商机金额", "负责人"];
const 客户方式 = async (name: string) => (await raw.customer.findFirstOrThrow({ where: { name } })).assignWay;
const 项目方式 = async (name: string) => (await raw.project.findFirstOrThrow({ where: { name } })).assignMode;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await raw.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  await raw.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("导入没填分配方式", () => {
  it("只导客户、分配方式空：客户这格留空，不自己填默认值", async () => {
    await 导([表("客户.xlsx", "customer", 客户头, [["C1", "空值客户甲", "13800000101", "张伟", ""]])]);
    expect(await 客户方式("空值客户甲")).toBeNull();
  });

  it("再导商机建项目：项目自动填（含「展会」→ 个人自持，否则 自动分配），客户按最早的项目回填", async () => {
    await 导([表("客户.xlsx", "customer", 客户头, [["C1", "空值客户乙", "13800000102", "张伟", ""], ["C2", "空值客户丙", "13800000103", "张伟", ""]])]);
    expect(await 客户方式("空值客户乙")).toBeNull();
    await 导([表("商机.xlsx", "opportunity", 商机头, [["O1", "C1", "乙的普通项目", "需求确认", "1万", "张伟"], ["O2", "C2", "丙的展会项目", "需求确认", "1万", "张伟"]])]);
    expect(await 项目方式("乙的普通项目")).toBe("自动分配");
    expect(await 项目方式("丙的展会项目")).toBe("个人自持");
    expect(await 客户方式("空值客户乙")).toBe("自动分配");
    expect(await 客户方式("空值客户丙")).toBe("个人自持");
  });

  it("客户和商机同一趟导、客户分配方式空：先留空再回填成项目的值", async () => {
    await 导([
      表("客户.xlsx", "customer", 客户头, [["C1", "一趟客户丁", "13800000104", "张伟", ""]]),
      表("商机.xlsx", "opportunity", 商机头, [["O1", "C1", "丁一期", "需求确认", "1万", "张伟"]]),
    ]);
    expect(await 项目方式("丁一期")).toBe("自动分配");
    expect(await 客户方式("一趟客户丁")).toBe("自动分配");
  });
});
