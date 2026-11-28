/**
 * Z7 联系人「贡献人」（Contact.createdById，P-挂靠-03）：首次录入联系人的账号记成贡献人，永久保留；
 * 导入的联系人记导入账号（原表联系人行没有创建人列）；已有联系人不补；编辑不改。
 * 钉的是每个会新建联系人的入口：客户页加联系人（saveContact）、建档向导 / 只建客户（向导接着建）、
 * 新建客户弹窗带号（号码记到主联系人）、导入（客户表带联系人 / 联系人表 / 号码待补落主联系人）、老线索转项目。
 * 人名、公司名都是虚构的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 导入号落主联系人 } from "@/lib/enterprise/primary-contact-number";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); });

let 甲: string; // 当前登录的销售
let 乙: string; // 另一位（编辑的人）
let 导入人: string;

const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 联系人们 = (customerId: string) => prisma.contact.findMany({ where: { customerId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 人 = async (email: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  甲 = await 人("jia", "sales");
  乙 = await 人("yi", "sales");
  导入人 = (await prisma.user.create({ data: { email: "imp", name: "导入员", title: "管理员", role: "ADMIN", password: "x" } })).id;
  当(甲);
});

const 客户基 = (补: Record<string, unknown> = {}) => ({
  name: "向导客户", phone: "13900000001", school: null, grade: null, major: null,
  followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: 甲, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" }, ...补,
});
const 跟进 = { type: "PHONE", content: "电话聊了需求", occurredAt: "2026-10-20 10:00", 节点: "潜客培育", 明确回复: false };

describe("交互入口：记当前登录账号", () => {
  it("客户页加联系人（saveContact）：新建记我；乙之后编辑不改", async () => {
    const c = await prisma.customer.create({ data: { name: "客户一", phone: "", salesOwnerId: 甲 } });
    const r = await saveContact({ customerId: c.id, name: "新联系人", isPrimary: false, phone: "13900000011" });
    expect(r.ok).toBe(true);
    const [人] = await 联系人们(c.id);
    expect(人.createdById).toBe(甲);
    当(乙);
    await prisma.entMember.update({ where: { userId: 乙 }, data: { bizRole: "director" } });
    await saveContact({ id: 人.id, customerId: c.id, name: "改了名字", isPrimary: false, phone: "13900000011", 版本: 人.updatedAt.toISOString() } as never);
    const 后 = await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } });
    expect(后.name).toBe("改了名字");
    expect(后.createdById).toBe(甲);
  });

  it("建档向导：主要联系人记建档的人", async () => {
    const r = await 建档向导({
      客户: 客户基(), 联系人: { name: "王经理", position: "采购", phone: "13900000002" },
      项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 甲, 业务线: "内贸" }, 跟进,
    } as never);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const 们 = await prisma.contact.findMany({ where: { name: "王经理" } });
    expect(们.map((x) => x.createdById)).toEqual([甲]);
  });

  it("只建客户：主要联系人记建档的人", async () => {
    const r = await 建档只建客户({ 客户: 客户基({ name: "只建客户一" }), 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 } as never);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await 联系人们(r.customerId)).map((x) => x.createdById)).toEqual([甲]);
  });

  it("新建客户弹窗只填电话：自动建的主要联系人记我", async () => {
    const r = await saveCustomer({
      name: "弹窗客户", phone: "13900000031", school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 甲, channelId: null, referrerCustomerId: null, 企业资料: { bizLine: "内贸" },
    } as never);
    if (!(r as { ok?: boolean }).ok) throw new Error(JSON.stringify(r));
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "弹窗客户" } });
    expect((await 联系人们(c.id)).map((x) => x.createdById)).toEqual([甲]);
  });
});

describe("导入：记导入账号，已有联系人不补", () => {
  const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
  const 导 = async (表们: 读出的表[]) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 导入人, 表: 表们, 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    const r = await 只写一批(批次Id, { id: 导入人, name: "导入员" });
    expect(r.完了).toBe(true);
  };

  it("客户表带手机号：建出的主联系人记导入账号", async () => {
    await 导([表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "虚构远帆科技有限公司", "13800000002", "jia"]])]);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "虚构远帆科技有限公司" } });
    const 们 = await 联系人们(c.id);
    expect(们).toHaveLength(1);
    expect(们[0].createdById).toBe(导入人);
  });

  it("联系人表：联系人行记导入账号（原表没有创建人列）", async () => {
    await 导([
      表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "虚构远帆科技有限公司", "13800000002", "jia"]]),
      表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机"], [["P1", "C1", "赵经理", "13800000003"]]),
    ]);
    const p = await prisma.contact.findFirstOrThrow({ where: { name: "赵经理" } });
    expect(p.createdById).toBe(导入人);
  });

  it("号码落主联系人：给了账号就记，没给（老调用方）不记；已有联系人不补", async () => {
    const c = await prisma.customer.create({ data: { name: "客户二", phone: "", salesOwnerId: 甲 } });
    await prisma.$transaction((tx) => 导入号落主联系人(tx, c.id, "13800000004", "客户二", undefined, 导入人));
    expect((await 联系人们(c.id)).map((x) => x.createdById)).toEqual([导入人]);
    const d = await prisma.customer.create({ data: { name: "客户三", phone: "", salesOwnerId: 甲 } });
    await prisma.$transaction((tx) => 导入号落主联系人(tx, d.id, "13800000005", "客户三"));
    expect((await 联系人们(d.id)).map((x) => x.createdById)).toEqual([null]);
    // 已有主联系人：补号不改他的贡献人
    const e = await prisma.customer.create({ data: { name: "客户四", phone: "", salesOwnerId: 甲 } });
    const 老 = await prisma.contact.create({ data: { name: "老联系人", isPrimary: true, customerId: e.id } });
    await prisma.$transaction((tx) => 导入号落主联系人(tx, e.id, "13800000006", "客户四", undefined, 导入人));
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 老.id } })).createdById).toBeNull();
  });
});
