/**
 * T-1600：撤回归档导入，联系人后来有人补过东西（加号、关联项目、挂别的客户）的留下、写原因；没人动过的照旧撤净。
 * 顺带：客户因撞号没导，下面的联系人写清是跟着它没导。公司名、人名、号码都是虚构的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = (行: string[][]) => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], 行);
const 联系人表 = (行: string[][]) => 表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机", "邮箱", "微信"], 行);
const 我 = { id: "tester-id", name: "测试员" };
const 甲名 = "虚构远帆科技有限公司";

async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  return 批次Id;
}
/** 一位客户带一位联系人；客户电话 给了就会落进联系人的子表（第二个号） */
const 导一家 = (客户电话 = "", 手机 = "13900000011") => 导([客户表([["C1", 甲名, 客户电话, "张伟"]]), 联系人表([["P1", "C1", "虚构王经理", 手机, "wang@example.com", "wang_xugou"]])]);
const 王 = () => prisma.contact.findFirstOrThrow({ where: { name: "虚构王经理" } });
const 加号 = async (kind: string, value: string) => {
  const c = await 王();
  await prisma.contactMethod.create({ data: { customerId: c.customerId, contactId: c.id, kind, value, numberKey: value } });
};
const 另一家 = () => prisma.customer.create({ data: { name: "虚构海川贸易", phone: "", salesOwnerId: 我.id } });
const 剩 = async () => [await prisma.customer.count(), await prisma.contact.count(), await prisma.contactMethod.count(), await prisma.contactCustomer.count()];
async function 撤后留下(id: string, 原因: string) {
  const r = await 撤回一批(id, 我);
  expect(r).toMatchObject({ 完了: true, 删掉: 0, 留下数: 2 });
  expect(r.留下.find((x) => x.实体 === "contact")?.原因).toBe(原因);
  expect(r.留下.find((x) => x.实体 === "customer")?.原因).toContain("名下已经有这一批以外的");
  expect(await prisma.customer.count({ where: { name: 甲名 } })).toBe(1);
  return 王();
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("有人补过东西的留下", () => {
  it.each([["phone", "13900000022"], ["email", "second@example.com"], ["wechat", "second_xugou"], ["whatsapp", "13900000011"]])("加过第二个号（%s）", async (kind, value) => {
    const id = await 导一家();
    await 加号(kind, value);
    const c = await 撤后留下(id, "导入之后又给他加过联系方式");
    expect(await prisma.contactMethod.count({ where: { contactId: c.id } })).toBe(4);
  });

  it("导入自带两个号、人又加了第三个：三个号都在", async () => {
    const id = await 导一家("13900000033");
    await 加号("phone", "13900000022");
    const c = await 撤后留下(id, "导入之后又给他加过联系方式");
    const 号 = await prisma.contactMethod.findMany({ where: { contactId: c.id, kind: "phone" }, orderBy: { value: "asc" } });
    expect(号.map((x) => x.value)).toEqual(["13900000011", "13900000022", "13900000033"]);
  });

  it("关联到别的项目（不是主联系人）：关联、角色、立场都在", async () => {
    const id = await 导一家();
    const 家 = await 另一家();
    const p = await prisma.project.create({ data: { name: "虚构项目", customerId: 家.id, ownerId: 我.id, creatorId: 我.id } });
    await prisma.projectContact.create({ data: { projectId: p.id, contactId: (await 王()).id, roles: '["决策人"]', stance: "支持" } });
    const c = await 撤后留下(id, "有人把他关联到了项目");
    expect(await prisma.projectContact.findFirst({ where: { contactId: c.id } })).toMatchObject({ projectId: p.id, roles: '["决策人"]', stance: "支持" });
  });

  it("挂到另一位客户", async () => {
    const id = await 导一家();
    const 家 = await 另一家();
    await prisma.contactCustomer.create({ data: { contactId: (await 王()).id, customerId: 家.id } });
    const c = await 撤后留下(id, "他还挂在别的客户上");
    expect(await prisma.contactCustomer.count({ where: { contactId: c.id, customerId: 家.id } })).toBe(1);
  });

  it("改了第一个手机号：照旧按改过的留下", async () => {
    const id = await 导一家();
    await prisma.contact.update({ where: { id: (await 王()).id }, data: { phone: "13900000044" } });
    await 撤后留下(id, "导入之后又改过");
  });
});

describe("没人动过的撤净", () => {
  it.each([["一个号", "", "13900000011"], ["自带两个号", "13900000033", "13900000011"], ["座机", "", "0571-88886666"], ["WhatsApp 写法带国家码", "", "+8613900000011"], ["没写手机、客户号待补", "13900000033", ""]])(
    "%s：撤回 → 恢复 → 再撤回都对得上",
    async (_名, 客户电话, 手机) => {
      const id = await 导一家(客户电话, 手机);
      const 原 = await 剩();
      expect(await 撤回一批(id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect(await 剩()).toEqual([0, 0, 0, 0]);
      expect(await 恢复一批(id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect(await 剩()).toEqual(原);
      expect(await 撤回一批(id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
      expect(await 剩()).toEqual([0, 0, 0, 0]);
    },
  );

  it("座机原样再存一遍进了子表：不算补过", async () => {
    const id = await 导一家("", "0571-88886666");
    await prisma.contactMethod.create({ data: { customerId: (await 王()).customerId, contactId: (await 王()).id, kind: "landline", value: "0571-88886666", numberKey: "057188886666" } });
    expect(await 撤回一批(id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
  });
});

it("客户撞了已有客户没导：下面的联系人写清跟着它没导，不写找不到所属客户", async () => {
  const 家 = await 另一家();
  await prisma.contact.create({ data: { name: "虚构老联系人", phone: "13900000055", customerId: 家.id } });
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表([["C1", 甲名, "13900000055", "张伟"]]), 联系人表([["P1", "C1", "虚构王经理", "13900000011", "", ""]])], 建议器: null });
  const 批 = JSON.stringify(await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } }));
  expect(批).toContain(`所属客户「${甲名}」撞了已有客户没导，所以这一条也不导`);
  expect(批).not.toContain("找不到所属客户");
});
