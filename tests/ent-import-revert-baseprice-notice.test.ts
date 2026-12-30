/**
 * 导入撤回 × 「补底价」提醒（E-534）：
 *   导入建订单项目 → 撤回，提醒没了；导入把已有项目改进订单 → 撤回，项目恢复原阶段、提醒没了；
 *   已有订单项目被导入改了别的格子 → 撤回，原有提醒保留（项目仍在订单）。
 * 导入写成的订单不计提成，也就不催底价（T-1143）：进订单时没有提醒；撤回要删、要留的那条由用例自己记一条
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 开: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.开 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 补底价键 } from "@/packs/finance/lib/commission-db";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 我 = { id: "tester-id", name: "测试员" };
const 表 = (名: string, 实体: 读出的表["实体"], 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "杭州云帆科技有限公司", "13800000001", "张伟"]]);
const 商机表 = (阶段: string, 金额: string) =>
  表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], [["O1", "C1", "服务器采购", 阶段, "", 金额, "", ""]]);

async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
  await 重新试跑(批次Id, { 默认负责人Id: 张伟.id }, 我.id);
  await 定这批业务线(批次Id, "外贸");
  const r = await 只写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
}
const 项目 = () => prisma.project.findFirstOrThrow({ where: { name: "服务器采购" } });
const 提醒数 = async () => prisma.entNotice.count({ where: { dedupeKey: 补底价键((await 项目()).id) } });

const 记提醒 = async () => {
  const p = await 项目();
  await prisma.entNotice.create({ data: { userId: p.ownerId!, kind: "提成", title: "还没填底价", body: "", dedupeKey: 补底价键(p.id) } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.开 = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  const 张伟 = await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: 张伟.id, bizRole: "sales" } });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("导入撤回：补底价提醒", () => {
  it("导入建订单项目 → 撤回后项目没了、提醒 0 条", async () => {
    const id = await 导([客户表(), 商机表("备货安装", "12万")]);
    const pid = (await 项目()).id;
    await 撤回一批(id, 我);
    expect(await prisma.project.count({ where: { id: pid } })).toBe(0);
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(pid) } })).toBe(0);
  });

  it("导入把已有商机项目改进订单 → 撤回后回到原阶段、提醒 0 条", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    expect((await 项目()).phase).not.toBe("订单");
    const 二 = await 导([商机表("备货安装", "12万")]);
    expect((await 项目()).phase).toBe("订单");
    expect(await 提醒数()).toBe(0);
    await 记提醒();
    await 撤回一批(二, 我);
    expect((await 项目()).phase).not.toBe("订单");
    expect(await 提醒数()).toBe(0);
  });

  it("已有订单项目被导入改了别的格子 → 撤回后仍在订单、原有提醒保留", async () => {
    await 导([客户表(), 商机表("备货安装", "12万")]);
    expect(await 提醒数()).toBe(0);
    await 记提醒();
    const 二 = await 导([商机表("备货安装", "15万")]);
    expect((await 项目()).amount).toBe(150000);
    await 撤回一批(二, 我);
    expect((await 项目()).amount).toBe(120000);
    expect((await 项目()).phase).toBe("订单");
    expect(await 提醒数()).toBe(1);
  });
  it("撤回只删这个项目的补底价键，别的来源同 kind 提醒不动", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "12万")]);
    const p = await 项目();
    const 他 = await prisma.entNotice.create({ data: { userId: p.ownerId!, kind: "提成", title: "别的提成提醒", body: "", dedupeKey: "other-source:1" } });
    await 撤回一批(二, 我);
    expect(await 提醒数()).toBe(0);
    expect(await prisma.entNotice.count({ where: { id: 他.id } })).toBe(1);
  });
  it("导入前已有的补底价提醒（项目当时不在订单）→ 导入改进订单再撤回，该提醒仍在", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const p = await 项目();
    await prisma.entNotice.create({ data: { userId: p.ownerId!, kind: "提成", title: "导入前就有的补底价提醒", body: "", dedupeKey: 补底价键(p.id), createdAt: new Date(Date.now() - 3600_000) } });
    const 二 = await 导([商机表("备货安装", "12万")]);
    expect((await 项目()).phase).toBe("订单");
    await 撤回一批(二, 我);
    expect((await 项目()).phase).not.toBe("订单");
    expect(await 提醒数()).toBe(1);
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(p.id), title: "导入前就有的补底价提醒" } })).toBe(1);
  });
});
