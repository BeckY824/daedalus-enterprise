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
import { saveContact, deleteContact, deleteUnassignedContact, detachContact, restoreContact, undoDetachContact, saveUnassignedContact } from "@/app/(app)/customers/[id]/actions";
import { 执行导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";
import { 清空暂存 } from "@/lib/import/staging";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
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

describe("原表创建人 → 贡献人（P-挂靠-03：对上在职账号记他，对不上 / 重名 / 没这一列记导入账号）", () => {
  const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
  const 导 = async (表们: 读出的表[]) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 导入人, 表: 表们, 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    expect((await 只写一批(批次Id, { id: 导入人, name: "导入员" })).完了).toBe(true);
  };
  const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "创建人"];
  const 主联系人 = async (客户名: string) => {
    const c = await prisma.customer.findFirstOrThrow({ where: { name: 客户名 } });
    return (await 联系人们(c.id))[0];
  };

  it("客户表带出的主联系人：创建人对上在职账号记他（jia），对不上记导入账号", async () => {
    await 导([表("客户.xlsx", "customer", 客户头, [["C1", "虚构甲客户", "13800000011", "jia", "jia"], ["C2", "虚构乙客户", "13800000012", "jia", "查无此人"]])]);
    expect((await 主联系人("虚构甲客户")).createdById).toBe(甲);
    expect((await 主联系人("虚构乙客户")).createdById).toBe(导入人);
  });

  it("重名（两个在职账号叫同一个名字）不替人挑：记导入账号", async () => {
    await prisma.user.create({ data: { email: "dup1", name: "重名某", title: "", role: "SALES", password: "x" } });
    await prisma.user.create({ data: { email: "dup2", name: "重名某", title: "", role: "SALES", password: "x" } });
    for (const u of await prisma.user.findMany({ where: { name: "重名某" } })) await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    await 导([表("客户.xlsx", "customer", 客户头, [["C1", "虚构重名客户", "13800000013", "jia", "重名某"]])]);
    expect((await 主联系人("虚构重名客户")).createdById).toBe(导入人);
  });

  it("已停用的账号当没账号：记导入账号", async () => {
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    await 导([表("客户.xlsx", "customer", 客户头, [["C1", "虚构离职客户", "13800000014", "jia", "yi"]])]);
    expect((await 主联系人("虚构离职客户")).createdById).toBe(导入人);
  });

  it("联系人表：有「创建人」列对上记他，对不上记导入账号", async () => {
    await 导([
      表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "虚构远帆科技有限公司", "13800000002", "jia"]]),
      表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机", "创建人"], [["P1", "C1", "孙经理", "13800000021", "yi"], ["P2", "C1", "周经理", "13800000022", "没这人"]]),
    ]);
    expect((await prisma.contact.findFirstOrThrow({ where: { name: "孙经理" } })).createdById).toBe(乙);
    expect((await prisma.contact.findFirstOrThrow({ where: { name: "周经理" } })).createdById).toBe(导入人);
  });
});

describe("线索导入（线索落项目）：新建的主联系人记导入账号", () => {
  it("线索表带联系人 + 手机号：客户 + 主联系人，主联系人 createdById = 导入账号", async () => {
    const t: 读出的表 = { 名: "线索.xlsx", 实体: "lead", 表头: ["线索ID", "线索名称", "联系人", "手机", "负责人"], 行: [["L1", "虚构线索客户", "吴经理", "13800000031", "jia"]], 行号: [2], 提醒: [] };
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 导入人, 表: [t], 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    expect((await 只写一批(批次Id, { id: 导入人, name: "导入员" })).完了).toBe(true);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "虚构线索客户" } });
    const 们 = await 联系人们(c.id);
    expect(们.map((x) => [x.name, x.createdById])).toEqual([["吴经理", 导入人]]);
  });
});

describe("移出 → 撤销 / 挂回：保留原贡献人", () => {
  it("saveContact 新建（记甲）→ 移出 → 撤销移出：同一个 id 回来，createdById 还是甲", async () => {
    const c = await prisma.customer.create({ data: { name: "客户五", phone: "", salesOwnerId: 甲 } });
    await prisma.contact.create({ data: { name: "主联系人", isPrimary: true, customerId: c.id } });
    expect((await saveContact({ customerId: c.id, name: "被移出的", isPrimary: false, phone: "13900000041" })).ok).toBe(true);
    const 人 = await prisma.contact.findFirstOrThrow({ where: { name: "被移出的" } });
    expect(人.createdById).toBe(甲);
    expect((await detachContact(人.id)).ok).toBe(true);
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id: 人.id } })).createdById).toBe(甲);
    expect((await undoDetachContact(人.id, false)).ok).toBe(true);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).createdById).toBe(甲);
  });

  it("移出后挂到别的客户：贡献人也带过去", async () => {
    const c = await prisma.customer.create({ data: { name: "客户六", phone: "", salesOwnerId: 甲 } });
    const d = await prisma.customer.create({ data: { name: "客户七", phone: "", salesOwnerId: 甲 } });
    await prisma.contact.create({ data: { name: "主联系人", isPrimary: true, customerId: c.id } });
    await saveContact({ customerId: c.id, name: "要换家的", isPrimary: false, phone: "13900000042" });
    const 人 = await prisma.contact.findFirstOrThrow({ where: { name: "要换家的" } });
    await detachContact(人.id);
    const 散 = await prisma.unassignedContact.findUniqueOrThrow({ where: { id: 人.id } });
    const r = await saveUnassignedContact({ id: 散.id, 版本: 散.updatedAt.toISOString(), name: 散.name, phone: 散.phone ?? "", isPrimary: false, customerId: d.id } as never);
    expect(r.ok).toBe(true);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).customerId).toBe(d.id);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).createdById).toBe(甲);
  });
});

describe("删掉 → 撤销：保留原贡献人（T-0872）", () => {
  /** 甲建一位联系人并移出，回到未归属那一行 */
  const 移出的 = async (name: string, phone: string) => {
    const c = await prisma.customer.create({ data: { name: `${name}的客户`, phone: "", salesOwnerId: 甲 } });
    await prisma.contact.create({ data: { name: "主联系人", isPrimary: true, customerId: c.id } });
    expect((await saveContact({ customerId: c.id, name, isPrimary: false, phone })).ok).toBe(true);
    const 人 = await prisma.contact.findFirstOrThrow({ where: { name } });
    expect((await detachContact(人.id)).ok).toBe(true);
    return { id: 人.id, customerId: c.id };
  };
  const 当管理 = async () => {
    await prisma.entMember.upsert({ where: { userId: 导入人 }, create: { userId: 导入人, bizRole: "director" }, update: {} });
    mocks.user = { ...mocks.user, id: 导入人, name: "导入员", role: "ADMIN" };
  };
  const 删 = async (id: string) => {
    const r = await deleteUnassignedContact(id);
    if (!r.ok) throw new Error(r.error);
    return r.快照;
  };

  it("移出 → 删掉 → 管理员撤销 → 再挂回：贡献人还是甲，不是撤销的人", async () => {
    const { id, customerId } = await 移出的("四步都走的", "13900000051");
    await 当管理();
    const 快照 = await 删(id);
    expect(await restoreContact(快照)).toEqual({ ok: true });
    const 散 = await prisma.unassignedContact.findUniqueOrThrow({ where: { id } });
    expect(散.createdById).toBe(甲);
    expect((await saveUnassignedContact({ id, 版本: 散.updatedAt.toISOString(), name: 散.name, phone: 散.phone ?? "", isPrimary: false, customerId } as never)).ok).toBe(true);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id } })).createdById).toBe(甲);
  });

  it("删两回、撤两回：第二回也认得回；界面交回的贡献人一概不信", async () => {
    const { id } = await 移出的("删两回的", "13900000052");
    await 当管理();
    await restoreContact(await 删(id));
    await restoreContact({ ...(await 删(id)), createdById: 乙 } as never);
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id } })).createdById).toBe(甲);
  });

  it("上线前删的（删除记录里没记贡献人）：照样撤得回来，贡献人留空，不记成撤销的人", async () => {
    const { id } = await 移出的("上线前删的", "13900000053");
    await 当管理();
    const 快照 = await 删(id);
    const 记录 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Contact", entityId: id, action: "delete" } });
    const { 贡献人id: _去, ...旧明细 } = JSON.parse(记录.detail!) as Record<string, unknown>;
    await prisma.auditLog.update({ where: { id: 记录.id }, data: { detail: JSON.stringify(旧明细) } });
    expect(await restoreContact(快照)).toEqual({ ok: true });
    const 散 = await prisma.unassignedContact.findUniqueOrThrow({ where: { id } });
    expect(散.createdById).toBeNull();
    expect(散.phone).toBe("13900000053");
  });

  it("本来就没有贡献人的：删除记录里不写「贡献人id」这一格（展开不多一行空的），撤销后贡献人留空", async () => {
    const c = await prisma.customer.create({ data: { name: "没贡献人的客户", phone: "", salesOwnerId: 甲 } });
    const 挂 = await prisma.contact.create({ data: { name: "没贡献人挂着的", customerId: c.id } });
    const 散 = await prisma.unassignedContact.create({ data: { id: "no-contributor-1", name: "没贡献人散着的", phone: "13900000054", ownerId: 甲 } });
    await 当管理();
    const r = await deleteContact(挂.id);
    if (!r.ok) throw new Error(r.error);
    const 快照 = await 删(散.id);
    for (const id of [挂.id, 散.id]) {
      const 记录 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Contact", entityId: id, action: "delete" } });
      expect(Object.keys(JSON.parse(记录.detail!) as object)).not.toContain("贡献人id");
    }
    expect(await restoreContact(快照)).toEqual({ ok: true });
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id: 散.id } })).createdById).toBeNull();
  });

  it("挂着的联系人删掉 → 撤销：企业版从回收站拿回、不是企业版照快照新建，贡献人都还是甲", async () => {
    for (const 版 of ["1", ""]) {
      vi.stubEnv("CRM_ENTERPRISE", 版);
      const c = await prisma.customer.create({ data: { name: `挂着的客户${版}`, phone: "", salesOwnerId: 甲 } });
      const 人 = await prisma.contact.create({ data: { name: `挂着的${版}`, customerId: c.id, createdById: 甲 } });
      await 当管理();
      const r = await deleteContact(人.id);
      if (!r.ok) throw new Error(r.error);
      expect(await restoreContact(r.快照)).toEqual({ ok: true });
      expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).createdById).toBe(甲);
    }
  });
});

describe("客户页导入抽屉：企业版新建客户带出的主联系人记导入的人", () => {
  it("执行导入：主联系人 createdById = 当前账号", async () => {
    清空暂存();
    await prisma.entMember.update({ where: { userId: 甲 }, data: { bizRole: "director" } });
    const 表头 = ["客户名称", "手机号", "联系人"];
    const 方案: 导入方案 = { 表头, 数据: [["虚构抽屉客户", "13600000051", "钱经理"]], 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" };
    const r = await 执行导入(方案, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "虚构抽屉客户" } });
    expect((await 联系人们(c.id)).map((x) => x.createdById)).toEqual([甲]);
  });
});

describe("定冲突补号", () => {
  it("采用原系统带出客户电话：落成的主联系人记定冲突的人（不是 null）", async () => {
    const 头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "备注"];
    const 导一 = async (备注: string) => {
      const t: 读出的表 = { 名: "客户.xlsx", 实体: "customer", 表头: 头, 行: [["C1", "虚构冲突客户", "13800000061", "jia", 备注]], 行号: [2], 提醒: [] };
      const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 导入人, 表: [t], 建议器: null });
      await 定这批业务线(批次Id, "外贸");
      expect((await 只写一批(批次Id, { id: 导入人, name: "导入员" })).完了).toBe(true);
    };
    await 导一("老备注");
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "虚构冲突客户" } });
    await prisma.customer.update({ where: { id: c.id }, data: { remark: "我们改的" } });
    await 导一("原系统改的");
    const 冲 = await prisma.entConflict.findFirstOrThrow();
    // 老冲突里带客户电话的那一支：号记成待补、整笔定完落到主联系人
    const 字段 = JSON.parse(冲.fields);
    字段.phone = { 原系统: "13800000062", 我们: null, 上次: null };
    await prisma.entConflict.update({ where: { id: 冲.id }, data: { fields: JSON.stringify(字段) } });
    await prisma.contactMethod.deleteMany({ where: { customerId: c.id } });
    await prisma.contact.deleteMany({ where: { customerId: c.id } });
    await 定冲突([冲.id], "采用原系统", { id: 导入人, name: "导入员" });
    expect((await 联系人们(c.id)).map((x) => x.createdById)).toEqual([导入人]);
  });
});
