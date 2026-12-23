/**
 * 企业版导入（设置里那条）：WhatsApp 列里的号码就是手机号；外贸只有 WhatsApp 用户名、没有号码的行不导入（T-0982）。
 * 公司名、号码都是编造的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

const 我 = { id: "tester-id", name: "测试员" };
const 头 = ["记录ID", "客户全称", "手机号码", "WhatsApp", "微信", "城市", "备注"];
const 表 = (行: string[][], 实体: 实体 = "customer", 表头 = 头): 读出的表 => ({ 名: `${实体}.xlsx`, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 跑 = (...表们: 读出的表[]) => 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
async function 导(线: string, ...表们: 读出的表[]) {
  const { 批次Id, 报告 } = await 跑(...表们);
  await 定这批业务线(批次Id, 线);
  return { 批次Id, 报告, r: await 写一批(批次Id, 我) };
}
/** 这家客户联系人身上的全部手机号 */
async function 号们(name: string) {
  const c = await prisma.customer.findFirstOrThrow({ where: { name }, include: { contacts: { include: { contactMethods: true } } } });
  return [...new Set(c.contacts.flatMap((x) => [x.phone ?? "", ...x.contactMethods.filter((m) => m.kind === "phone").map((m) => m.value)]).filter(Boolean))].sort();
}
const 没写 = async (id: string) => JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).note || "[]") as { 行号?: number; 原因: string }[];
const 缺号 = "外贸客户要有手机号，这一行只有 WhatsApp 用户名";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("WhatsApp 列的号码按手机号导入", () => {
  it.each([
    ["+44 7700 900123", "+447700900123"],
    ["+1-415-555-0123", "+14155550123"],
    ["https://wa.me/447700900123", "+447700900123"],
    ["wa.me/447700900123?text=hi", "+447700900123"],
    ["447700900123", "+447700900123"],
    ["+86 139 0000 0101", "13900000101"],
  ])("%s 转成手机号", async (写法, 号) => {
    const { r } = await 导("外贸", 表([["C1", "示例甲", "", 写法, "", "", ""]]));
    expect(r).toMatchObject({ 新建: 1 });
    expect(await 号们("示例甲")).toEqual([号]);
  });

  it("手机号列已有同一个号不重复建；不同的号两个都留，撤回一起退", async () => {
    const { 批次Id } = await 导("外贸", 表([["C1", "示例甲", "13900000101", "+86 139-0000-0101", "", "", ""], ["C2", "示例乙", "13900000102", "+44 7700 900123", "", "", ""]]));
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    expect(await 号们("示例乙")).toEqual(["+447700900123", "13900000102"]);
    await 撤回一批(批次Id, 我);
    expect(await prisma.contactMethod.count({ where: { contact: { deletedAt: null } } })).toBe(0);
  });

  it("查重走手机号：撞上已有客户的不导，本批两行同号的并成一条", async () => {
    await 导("外贸", 表([["C1", "示例甲", "", "+44 7700 900123", "", "", ""]]));
    const { 报告 } = await 跑(表([["C2", "示例乙", "", "wa.me/447700900123", "", "", ""], ["C3", "示例丙", "13900000103", "+44 7700 900124", "", "", ""], ["C4", "示例丁", "", "+447700900124", "", "", ""]]));
    expect(报告.问题.find((q) => q.外部ID === "C2")).toMatchObject({ 级别: "跳过", 说明: expect.stringContaining("撞了") });
    expect(报告.问题.some((q) => q.外部ID === "C4" && q.说明.includes("合成一条"))).toBe(true);
    expect(报告.预演?.合计).toMatchObject({ 新建: 1 });
  });
});

describe("联系人表、线索表里的 WhatsApp 列", () => {
  it("号码当手机号，不再进备注；外贸线索只有用户名的不导", async () => {
    const { 批次Id } = await 导("外贸", 表([["C1", "示例甲", "", "", "", "", ""]]), 表([["P1", "C1", "示例联系人", "+44 7700 900123"]], "contact", ["联系人ID", "客户ID", "姓名", "WhatsApp"]),
      表([["L1", "示例线索一", "+44 7700 900125"], ["L2", "示例线索二", "@demo_lead"]], "lead", ["线索ID", "线索名称", "WhatsApp 号码"]));
    expect(await prisma.contact.findFirst({ where: { name: "示例联系人" } })).toMatchObject({ phone: "+447700900123", remark: null });
    expect((await prisma.lead.findMany()).map((x) => [x.name, x.phone])).toEqual([["示例线索一", "+447700900125"]]);
    expect(await 没写(批次Id)).toMatchObject([{ 行号: 3, 原因: expect.stringContaining(缺号) }]);
  });
});

describe("外贸只有用户名的行不导入", () => {
  const 行 = [["C1", "示例甲", "", "@demo_one", "", "", ""], ["C2", "示例乙", "", "Demo_Two", "", "", ""], ["C3", "示例丙", "13900000103", "@demo_three", "", "", ""], ["C4", "示例丁", "", "@demo_four", "wx_demo_four", "", ""], ["C5", "示例戊", "", "", "", "", ""]];

  it("选外贸：预览和结果逐行写原因，有手机号、有微信、本来就空着的照旧导", async () => {
    const { 批次Id, 报告, r } = await 导("外贸", 表(行));
    expect(报告.外贸缺号).toBe(2);
    expect(报告.问题.filter((q) => q.说明.includes(缺号)).map((q) => q.行号)).toEqual([2, 3]);
    expect(r).toMatchObject({ 新建: 3, 失败: 2 });
    expect((await 没写(批次Id)).map((x) => [x.行号, x.原因.includes(缺号)])).toEqual([[2, true], [3, true]]);
    expect((await prisma.customer.findMany({ orderBy: { name: "asc" } })).map((c) => c.name).sort()).toEqual(["示例丙", "示例丁", "示例戊"].sort());
    expect(JSON.stringify([await prisma.customer.findMany(), await prisma.customerExtra.findMany(), await prisma.contact.findMany()]).toLowerCase()).not.toMatch(/@?demo_(one|two|three)/);
  });

  it.each(["内贸", "暂不分配"])("选%s：照旧导入", async (线) => {
    const { r } = await 导(线, 表(行));
    expect(r).toMatchObject({ 新建: 5, 失败: 0 });
  });

  it("联系人表里有手机号的，这家不算没号", async () => {
    const { 报告, r } = await 导("外贸", 表([["C1", "示例甲", "", "@demo_one", "", "", ""]]), 表([["P1", "C1", "示例联系人", "13900000105"]], "contact", ["联系人ID", "客户ID", "姓名", "手机"]));
    expect(报告.外贸缺号 ?? 0).toBe(0);
    expect(r).toMatchObject({ 新建: 2, 失败: 0 });
  });

  it("更新已有客户：别的格照写，只是不写用户名；换成号码就补成手机号", async () => {
    await 导("外贸", 表([["C1", "示例甲", "13900000101", "", "", "", "旧备注"]]));
    const 二 = await 导("外贸", 表([["C1", "示例甲", "", "@demo_one", "", "", "新备注"]]));
    expect(二.报告.问题.some((q) => q.外部ID === "C1" && q.说明.includes("没写进去"))).toBe(true);
    expect(二.r).toMatchObject({ 更新: 1, 失败: 0 });
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "示例甲" } })).remark).toBe("新备注");
    expect(await 号们("示例甲")).toEqual(["13900000101"]);
    await 导("外贸", 表([["C1", "示例甲", "13900000101", "+44 7700 900123", "", "", "新备注"]]));
    expect(await 号们("示例甲")).toEqual(["+447700900123", "13900000101"]);
  });
});
