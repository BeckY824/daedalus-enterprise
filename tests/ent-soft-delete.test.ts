/**
 * 企业版软删与回收站（P9，2026-10-29，lib/enterprise/soft-delete*.ts、settings/trash-actions.ts）。
 * 钉的是：删了的从列表 / 详情 / 统计里消失（Prisma 扩展统一滤 + 裸 SQL 各自带条件）；客户连带联系人、项目、沟通记录
 * 同一时刻进回收站、一起回来；单独删的所属客户还在回收站里先不让恢复；30 天到期真删、线索退回；
 * 只认业务角色（V3.5.1）：删除 = 负责人本人或系统管理员；回收站看 / 恢复 = 系统管理员 + 回收站副手；彻底删除只给系统管理员；账号 ADMIN / MANAGER、管理员都不算；
 * 查重不把回收站里的当在用的撞（全公司查号照旧不算；客户没有电话（E-260），号码都在联系人上），另由 回收站里查号 认出来拦下（客户 11-05（X-10））；不是企业版照旧真删。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null },
  企业版: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));
vi.mock("@/lib/enterprise/restore-number-to-contact", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/restore-number-to-contact")>();
  return { ...m, 捞回客户号落主联系人: vi.fn(m.捞回客户号落主联系人) };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { deleteCustomers, 删除前清点 } from "@/app/(app)/customers/actions";
import { deleteContact, deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 关键词分页 } from "@/app/(app)/customers/query";
import { 删项目, 项目不能删提示 } from "@/lib/project/db";
import { 看得到的客户数, 看得到的跟进数 } from "@/lib/scope-sql";
import { 全公司查号, 回收站里查号 } from "@/lib/enterprise/contact-dedupe";
import { 回收站列表, 恢复, 彻底删除, 清过期, 每天清一次, 看已删, 能管回收站, 能彻底删除 } from "@/lib/enterprise/soft-delete";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 回收站列表动作, 恢复回收站, 彻底删除回收站 } from "@/app/(app)/settings/trash-actions";
import { 从回收站捞回 } from "@/app/(app)/customers/number-actions";
import { 删除项目 } from "@/app/(app)/projects/actions";
import { 捞回客户号落主联系人 } from "@/lib/enterprise/restore-number-to-contact";
import { 只读角色话 } from "@/lib/enterprise/permissions";

let 老板: string, 管员: string, 总管: string, 销售经理: string, 市场: string, 销售: string, 主管: string;
let 张三: string, 李四: string, 联系人: string, 李四本人: string, 记录: string, 项目: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 天 = 86_400_000;
/** 数联系人时不算李四的主联系人（E-260 起李四的号记在他身上，和张三那几条无关） */
const 不算李四 = () => ({ id: { not: 李四本人 } });

beforeEach(async () => {
  await resetDb();
  mocks.企业版 = true;
  const 人 = async (email: string, name: string, role = "SALES") => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 人("boss", "老板", "ADMIN");
  总管 = await 人("dir", "总管");
  销售经理 = await 人("smgr", "销售经理");
  市场 = await 人("mkt", "市场小李");
  销售 = await 人("s1", "小王");
  主管 = await 人("m1", "主管账号", "MANAGER");
  管员 = await 人("adm", "管理员账号", "ADMIN");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板, bizRole: "director" },
      { userId: 管员, bizRole: "admin" },
      { userId: 总管, bizRole: "director" },
      { userId: 销售经理, bizRole: "sales_mgr" },
      { userId: 市场, bizRole: "marketing_mgr" },
      { userId: 销售, bizRole: "sales", managerId: 销售经理 },
      { userId: 主管, bizRole: "sales" },
    ],
  });
  当(老板, "ADMIN");
  // 企业版客户没有电话（E-260）：「客户的号」记在联系人上，Customer.phone 空串——13800000001 是张妈妈号码几行里的第二个号（跟张妈妈同一时刻删），
  // 13800000002 是李四的主联系人「李四本人」的号
  张三 = (await prisma.customer.create({ data: { name: "张三", phone: "", salesOwnerId: 销售 } })).id;
  李四 = (await prisma.customer.create({ data: { name: "李四", phone: "", salesOwnerId: 销售 } })).id;
  联系人 = (await prisma.contact.create({ data: { customerId: 张三, name: "张妈妈", phone: "13900000001", email: "z@x.com", isPrimary: true } })).id;
  await prisma.contactMethod.create({ data: { customerId: 张三, contactId: 联系人, kind: "phone", value: "13800000001", numberKey: "13800000001" } });
  李四本人 = (await prisma.contact.create({ data: { customerId: 李四, name: "李四本人", phone: "13800000002", isPrimary: true } })).id;
  记录 = (await prisma.followUp.create({ data: { customerId: 张三, ownerId: 销售, type: "CALL", title: "电话", content: "聊了", status: "已完成", occurredAt: new Date(Date.now() - 天) } })).id;
  项目 = (await prisma.project.create({ data: { customerId: 张三, ownerId: 销售, creatorId: 销售, name: "官网改版", phase: "售前", node: "初步接洽" } })).id;
  await prisma.lead.create({ data: { name: "张三线索", phone: "13800000001", ownerId: 销售, customerId: 张三, status: "已转化", convertedAt: new Date() } });
});

afterAll(async () => { await prisma.$disconnect(); });

/** X-74：客户最后一个项目不能单删，测单删项目时先给客户补一个二期 */
const 补二期 = () => prisma.project.create({ data: { customerId: 张三, ownerId: 销售, creatorId: 销售, name: "二期", phase: "售前", node: "初步接洽" } });

describe("删客户进回收站：列表 / 详情 / 统计里都没了", () => {
  it("客户和名下的联系人、项目、沟通记录同一时刻软删，Prisma 读的都滤掉，行还在库里", async () => {
    expect(await 删除前清点([张三])).toMatchObject({ 进回收站: true, 项目: 1, 联系人: 1, 跟进: 1 });
    expect(await deleteCustomers([张三])).toMatchObject({ ok: true, deleted: 1, 留下联系人: 0 });

    // 列表、详情、统计
    expect((await prisma.customer.findMany({ select: { id: true } })).map((c) => c.id)).toEqual([李四]);
    expect(await prisma.customer.findUnique({ where: { id: 张三 } })).toBeNull();
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.contact.count({ where: 不算李四() })).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.project.findFirst({ where: { id: 项目 } })).toBeNull();
    const 分组 = await prisma.followUp.groupBy({ by: ["ownerId"], _count: { _all: true } });
    expect(分组).toEqual([]);
    // 线索还是线索（客户进回收站，线索页照旧在）
    expect(await prisma.lead.count()).toBe(1);
    // 裸 SQL 那几句（范围计数、关键词列表）
    expect(await 看得到的客户数()).toBe(1);
    expect(await 看得到的跟进数({})).toBe(0);
    expect((await 关键词分页({ keyword: "张三" }, 1, 20))?.total ?? 0).toBe(0);

    // 库里还在，四张表同一个 deletedAt；没有搬进未归属
    const c = await raw.customer.findUniqueOrThrow({ where: { id: 张三 } });
    expect(c.deletedAt).not.toBeNull();
    const t = c.deletedAt!.getTime();
    expect((await raw.contact.findUniqueOrThrow({ where: { id: 联系人 } })).deletedAt?.getTime()).toBe(t);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目 } })).deletedAt?.getTime()).toBe(t);
    expect((await raw.followUp.findUniqueOrThrow({ where: { id: 记录 } })).deletedAt?.getTime()).toBe(t);
    expect(await raw.unassignedContact.count()).toBe(0);
    // 看已删() 里看得到
    expect(await 看已删(() => prisma.customer.count())).toBe(2);
  });

  it("带出来的关联和 _count 也滤：李四名下单独删的沟通记录不算", async () => {
    const f = await prisma.followUp.create({ data: { customerId: 李四, ownerId: 销售, type: "CALL", title: "", content: "要删的", status: "已完成", occurredAt: new Date() } });
    await prisma.followUp.create({ data: { customerId: 李四, ownerId: 销售, type: "CALL", title: "", content: "留着的", status: "已完成", occurredAt: new Date() } });
    expect((await deleteFollowUp(f.id, 李四)).ok).toBe(true);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: 李四 }, include: { followUps: true, _count: { select: { followUps: true } } } });
    expect(c.followUps.map((x) => x.content)).toEqual(["留着的"]);
    expect(c._count.followUps).toBe(1);
    expect(await prisma.customer.count({ where: { followUps: { some: { content: "要删的" } } } })).toBe(0);
  });
});

describe("回收站列表与恢复", () => {
  it("随客户一起删的不单列，算在客户的连带里；恢复客户一起回来", async () => {
    await deleteCustomers([张三]);
    const 列 = await 回收站列表({ id: 老板, role: "ADMIN" });
    expect(列).toHaveLength(1);
    expect(列[0]).toMatchObject({ 表: "Customer", id: 张三, 名称: "张三", 客户: null, 连带: { 联系人: 1, 项目: 1, 沟通记录: 1 } });
    expect(列[0].剩几天).toBe(30);

    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Customer", 张三)).toMatchObject({ ok: true, 连带: 3 });
    expect(await prisma.customer.count()).toBe(2);
    expect(await prisma.contact.count({ where: 不算李四() })).toBe(1);
    expect(await prisma.project.count()).toBe(1);
    expect(await prisma.followUp.count()).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 张三 } })).lastFollowAt).not.toBeNull();
    expect(await 回收站列表({ id: 老板, role: "ADMIN" })).toEqual([]);
  });

  it("11-24 恢复客户按删除时刻匹配 0 行（触发器吞掉恢复那条 UPDATE 来模拟）：不改客户、也不捞回客户号落主联系人", async () => {
    await deleteCustomers([张三]);
    // 触发器吞掉恢复那条 UPDATE（RAISE(IGNORE)）= 按删除时刻匹配到 0 行
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t_skip_restore BEFORE UPDATE OF "deletedAt" ON "Customer" WHEN NEW."deletedAt" IS NULL BEGIN SELECT RAISE(IGNORE); END`);
    vi.mocked(捞回客户号落主联系人).mockClear();
    try {
      await 恢复({ id: 老板, role: "ADMIN" }, "Customer", 张三);
      expect(捞回客户号落主联系人).not.toHaveBeenCalled();
      expect((await 回收站列表({ id: 老板, role: "ADMIN" })).length).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER t_skip_restore`);
    }
  });

  it("早些时候单独删的那条，恢复客户时照旧留在回收站；客户在回收站里时子项不让单独恢复", async () => {
    expect((await deleteContact(联系人)).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await deleteCustomers([张三]);
    const 列 = await 回收站列表({ id: 老板, role: "ADMIN" });
    expect(列.map((r) => r.表).sort()).toEqual(["Contact", "Customer"]);
    expect(列.find((r) => r.表 === "Contact")).toMatchObject({ 名称: "张妈妈", 客户: { id: 张三, 也删了: true } });
    expect(列.find((r) => r.表 === "Customer")?.连带).toEqual({ 联系人: 0, 项目: 1, 沟通记录: 1 });

    const 不让 = await 恢复({ id: 老板, role: "ADMIN" }, "Contact", 联系人);
    expect(不让).toMatchObject({ ok: false });
    expect(!不让.ok && 不让.error).toContain("先恢复客户");

    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Customer", 张三)).toMatchObject({ ok: true, 连带: 2 });
    expect(await prisma.contact.count({ where: 不算李四() })).toBe(0);
    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Contact", 联系人)).toMatchObject({ ok: true, 连带: 0 });
    expect(await prisma.contact.count({ where: 不算李四() })).toBe(1);
  });

  it("单独删的项目（老数据）、沟通记录各自进回收站，各自恢复", async () => {
    await 补二期();
    // V3.5.1 删项目 = 项目负责人本人或系统管理员：账号 ADMIN 没业务角色的被拒；系统管理员删了进回收站（负责人本人见 ent-project-no-delete）
    expect(await 删项目({ id: 管员, role: "ADMIN" }, 项目)).toMatchObject({ ok: false, error: 项目不能删提示 });
    expect(await prisma.project.count()).toBe(2);
    expect(await 删项目({ id: 老板, role: "ADMIN" }, 项目)).toMatchObject({ ok: true });
    expect((await deleteFollowUp(记录, 张三)).ok).toBe(true);
    expect(await prisma.project.count()).toBe(1);
    expect(await prisma.followUp.count()).toBe(0);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 张三 } })).lastFollowAt).toBeNull();
    expect(await raw.project.count()).toBe(2);
    const 列 = await 回收站列表({ id: 老板, role: "ADMIN" });
    expect(列.map((r) => r.表).sort()).toEqual(["FollowUp", "Project"]);

    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Project", 项目)).toMatchObject({ ok: true });
    expect(await 恢复({ id: 老板, role: "ADMIN" }, "FollowUp", 记录)).toMatchObject({ ok: true });
    expect(await prisma.project.count()).toBe(2);
    expect(await prisma.followUp.count()).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 张三 } })).lastFollowAt).not.toBeNull();
  });

  it("P-删-09 恢复项目归客户现负责人；客户在客户公海就拦", async () => {
    await 补二期();
    expect(await 删项目({ id: 老板, role: "ADMIN" }, 项目)).toMatchObject({ ok: true });
    // 删了以后客户转给销售经理
    // 1212A-70f 起项目只跟同一条线的客户负责人走（跨线留原负责人另有用例），这里给他设上内贸线
    await prisma.entMember.update({ where: { userId: 销售经理 }, data: { line: "内贸" } });
    await prisma.customer.update({ where: { id: 张三 }, data: { salesOwnerId: 销售经理 } });
    await prisma.customerPool.create({ data: { customerId: 张三, reason: "手动" } });
    const 拦 = await 恢复({ id: 老板, role: "ADMIN" }, "Project", 项目);
    expect(拦).toMatchObject({ ok: false });
    expect(拦.ok ? "" : 拦.error).toContain("客户公海");
    expect(await prisma.project.count()).toBe(1);

    await prisma.customerPool.delete({ where: { customerId: 张三 } });
    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Project", 项目)).toMatchObject({ ok: true });
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目 } });
    expect(p.ownerId).toBe(销售经理);
    const 痕 = await prisma.projectNodeLog.findFirst({ where: { projectId: 项目, kind: "transfer" } });
    expect(痕).toMatchObject({ fromOwnerId: 销售, toOwnerId: 销售经理 });
  });

  it("P-删-09 客户负责人没变：恢复后负责人照旧、不留转让痕", async () => {
    await 补二期();
    expect(await 删项目({ id: 老板, role: "ADMIN" }, 项目)).toMatchObject({ ok: true });
    expect(await 恢复({ id: 老板, role: "ADMIN" }, "Project", 项目)).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).ownerId).toBe(销售);
    expect(await prisma.projectNodeLog.count({ where: { projectId: 项目, kind: "transfer" } })).toBe(0);
  });

  it("P-删-10 系统管理员删同事负责的项目：通知这位项目负责人；负责人自己删不通知", async () => {
    await 补二期();
    当(老板, "ADMIN");
    expect(await 删除项目(项目)).toMatchObject({ ok: true });
    const 收到 = await prisma.entNotice.findMany({ where: { userId: 销售 } });
    expect(收到).toHaveLength(1);
    expect(收到[0].title).toContain("官网改版");
    expect(收到[0].title).toContain("老板");
    expect(await prisma.entNotice.count({ where: { userId: 老板 } })).toBe(0);

    const 自己的 = (await prisma.project.create({ data: { customerId: 张三, ownerId: 销售, creatorId: 销售, name: "自己删", phase: "售前", node: "初步接洽" } })).id;
    当(销售);
    expect(await 删除项目(自己的)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { userId: 销售 } })).toBe(1);
  });

  it("回收站里的行改不到（update / updateMany 只碰没删的）", async () => {
    await deleteCustomers([张三]);
    expect((await prisma.customer.updateMany({ where: { id: 张三 }, data: { name: "改了" } })).count).toBe(0);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: 张三 } })).name).toBe("张三");
  });
});

describe("30 天到期清理", () => {
  it("满 30 天的真删：客户连同名下的没了，线索退回跟进中；没满的留着", async () => {
    await deleteCustomers([张三]);
    expect((await deleteFollowUp((await prisma.followUp.create({ data: { customerId: 李四, ownerId: 销售, type: "CALL", title: "", content: "x", status: "已完成", occurredAt: new Date() } })).id, 李四)).ok).toBe(true);

    expect(await 清过期(new Date(Date.now() + 29 * 天))).toEqual({ FollowUp: 0, Contact: 0, Project: 0, Customer: 0 });
    expect(await 看已删(() => prisma.customer.count())).toBe(2);

    const r = await 清过期(new Date(Date.now() + 31 * 天));
    expect(r).toMatchObject({ Customer: 1, FollowUp: 2, Contact: 1, Project: 1 });
    expect(await raw.customer.count()).toBe(1);
    expect(await raw.contact.count({ where: 不算李四() })).toBe(0);
    expect(await raw.project.count()).toBe(0);
    expect(await raw.followUp.count()).toBe(0);
    expect(await raw.lead.findFirstOrThrow()).toMatchObject({ customerId: null, status: "跟进中", convertedAt: null });
  });

  it("每天清一次：同一天只清一遍，第二天再清", async () => {
    await deleteCustomers([张三]);
    const 后 = new Date(Date.now() + 40 * 天);
    expect(await 每天清一次(后)).toMatchObject({ Customer: 1 });
    await prisma.followUp.update({ where: { id: (await prisma.followUp.create({ data: { customerId: 李四, ownerId: 销售, type: "CALL", title: "", content: "y", status: "已完成", occurredAt: new Date() } })).id }, data: { deletedAt: new Date(Date.now() - 31 * 天) } });
    expect(await 每天清一次(后)).toBeNull();
    expect(await raw.followUp.count()).toBe(1);
    expect(await 每天清一次(new Date(后.getTime() + 天))).toMatchObject({ FollowUp: 1 });
    expect(await raw.followUp.count()).toBe(0);
  });

  it("每天清一次：清理失败后下一分钟不重试，隔满 30 分钟才再试", async () => {
    await deleteCustomers([张三]);
    const 后 = new Date(Date.now() + 80 * 天);
    const 分 = 60_000;
    const 事务 = vi.spyOn(raw, "$transaction").mockRejectedValue(new Error("db busy"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(每天清一次(后)).rejects.toThrow("db busy");
    expect(事务).toHaveBeenCalledTimes(1);
    // 下一分钟、29 分钟：不再碰库
    expect(await 每天清一次(new Date(后.getTime() + 分))).toBeNull();
    expect(await 每天清一次(new Date(后.getTime() + 29 * 分))).toBeNull();
    expect(事务).toHaveBeenCalledTimes(1);
    // 满 30 分钟：再试（这回放行，清成功）
    事务.mockRestore();
    expect(await 每天清一次(new Date(后.getTime() + 30 * 分))).toMatchObject({ Customer: 1 });
  });
});

describe("谁能看、恢复、彻底删除", () => {
  it("看、恢复、彻底删除都只有系统管理员；账号 ADMIN / MANAGER、管理员、销售管理、市场管理、业务员都不行", async () => {
    const 看 = async (id: string, role = "SALES") => [await 能管回收站({ id, role }), await 能彻底删除({ id, role })];
    expect(await 看(老板, "ADMIN")).toEqual([true, true]);
    expect(await 看(总管)).toEqual([true, true]);
    expect(await 看(管员, "ADMIN")).toEqual([false, false]);
    expect(await 看(主管, "MANAGER")).toEqual([false, false]);
    expect(await 看(销售经理)).toEqual([false, false]);
    expect(await 看(市场)).toEqual([false, false]);
    expect(await 看(销售)).toEqual([false, false]);
  });

  it("服务端动作也拦：除了系统管理员谁都看不了、恢复不了、彻底删不了；系统管理员能彻底删除", async () => {
    await deleteCustomers([张三]);
    for (const [id, role] of [[销售, "SALES"], [主管, "MANAGER"], [销售经理, "SALES"], [管员, "ADMIN"]] as const) {
      当(id, role);
      expect(await 回收站列表动作()).toEqual({ ok: false, error: "只有系统管理员或回收站副手能看回收站" });
      expect(await 恢复回收站("Customer", 张三)).toEqual({ ok: false, error: "只有系统管理员或回收站副手能恢复" });
      expect(await 彻底删除回收站("Customer", 张三)).toEqual({ ok: false, error: "只有系统管理员能彻底删除" });
    }
    当(老板, "ADMIN");
    expect(await raw.customer.count()).toBe(2);
    expect(await 恢复回收站("Customer", 张三)).toMatchObject({ ok: true, 连带: 3 });
    expect(await prisma.auditLog.count({ where: { action: "restore", entityId: 张三 } })).toBe(1);

    await deleteCustomers([张三]);
    当(总管);
    expect(await 回收站列表动作()).toMatchObject({ ok: true, 能彻底删除: true });
    expect(await 彻底删除回收站("Customer", 张三)).toEqual({ ok: true });
    expect(await raw.customer.count()).toBe(1);
    expect(await raw.contact.count({ where: 不算李四() })).toBe(0);
    expect(await raw.lead.findFirstOrThrow()).toMatchObject({ customerId: null, status: "跟进中" });
    expect(await prisma.auditLog.count({ where: { action: "purge", entityId: 张三 } })).toBe(1);
  });

  it("删客户（V3.5.1）：负责人本人能软删自己的；直属上级、别的业务员、市场删不了；客户原样", async () => {
    for (const [id, role] of [[销售经理, "SALES"], [市场, "SALES"], [主管, "MANAGER"], [管员, "ADMIN"]] as const) {
      当(id, role);
      expect(await deleteCustomers([张三])).toEqual({ ok: false, error: "只有负责人本人或系统管理员能删除" });
    }
    expect(await prisma.customer.count()).toBe(2);
    当(销售);
    expect(await deleteCustomers([张三])).toMatchObject({ ok: true, deleted: 1 });
    expect(await raw.customer.findUniqueOrThrow({ where: { id: 张三 } })).toMatchObject({ deletedAt: expect.any(Date) });
  });

  it("不在回收站里的不能彻底删除（拿 id 绕不过去）", async () => {
    expect(await 彻底删除({ id: 老板, role: "ADMIN" }, "Customer", 李四)).toMatchObject({ ok: false });
    expect(await raw.customer.count()).toBe(2);
  });
});

describe("查重不算回收站里的", () => {
  // 企业版客户没有电话（E-260）：号码查重走全公司查号（比联系人号码、号码几行）；checkDuplicate 只比 Customer.phone，企业版不走
  it("同号全公司查号：删了的客户、联系人的号能再录", async () => {
    expect(await 全公司查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([张三]);
    expect(await 全公司查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([张三]);
    await deleteCustomers([张三]);
    expect(await 全公司查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([]);
    expect(await 全公司查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([]);
    expect(await 全公司查号(prisma, "邮箱", "z@x.com", "z@x.com")).toEqual([]);
    // 没删的照旧查得到
    expect(await 全公司查号(prisma, "手机号", "13800000002", "13800000002")).toEqual([李四]);
  });

  it("回收站里查号（客户 11-05（X-10））：删了的客户、联系人的号认得出；在用的不算；恢复了就回到在用的", async () => {
    expect(await 回收站里查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([]);
    await deleteCustomers([张三]);
    // 13800000001 在张妈妈的号码几行里：张妈妈跟客户同一时刻进回收站
    const 删时 = (await raw.customer.findUniqueOrThrow({ where: { id: 张三 } })).deletedAt;
    expect(删时).toBeInstanceOf(Date);
    expect((await raw.contact.findUniqueOrThrow({ where: { id: 联系人 } })).deletedAt).toEqual(删时);
    expect(await 回收站里查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([张三]);
    expect(await 回收站里查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([张三]);
    expect(await 回收站里查号(prisma, "邮箱", "z@x.com", "z@x.com")).toEqual([张三]);
    expect(await 回收站里查号(prisma, "手机号", "13800000002", "13800000002")).toEqual([]);
    expect((await 恢复({ id: 老板, role: "ADMIN" }, "Customer", 张三)).ok).toBe(true);
    expect(await 回收站里查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([]);
    expect(await 全公司查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([张三]);
  });

  it("客户还在、只删了联系人：这位联系人的号（主表电话、号码几行）都算回收站里的，别家的号照旧在用", async () => {
    expect((await deleteContact(联系人)).ok).toBe(true);
    expect(await 全公司查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([]);
    expect(await 回收站里查号(prisma, "手机号", "13900000001", "13900000001")).toEqual([张三]);
    expect(await 全公司查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([]);
    expect(await 回收站里查号(prisma, "手机号", "13800000001", "13800000001")).toEqual([张三]);
    expect(await 回收站里查号(prisma, "手机号", "13800000002", "13800000002")).toEqual([]);
    expect(await 全公司查号(prisma, "手机号", "13800000002", "13800000002")).toEqual([李四]);
  });
});

describe("查重捞回（客户 11-05：「可以捞回且只有查重触发时可以捞回」）", () => {
  const 回收站里 = (t: "customer" | "contact" | "project" | "followUp", id: string) =>
    看已删(() => (prisma[t] as unknown as { findUnique: (a: object) => Promise<{ deletedAt: Date | null } | null> }).findUnique({ where: { id }, select: { deletedAt: true } })).then((r) => !!r?.deletedAt);

  it("业务员查重撞上删了的客户：客户连同联系人、项目、跟进一起回来，负责人照原样；记一条审计；再查就不是回收站了", async () => {
    await deleteCustomers([张三]);
    当(销售);
    const r = await 从回收站捞回("手机号", "138 0000 0001");
    expect(r).toMatchObject({ ok: true, 提示: "已从回收站捞回 1 位客户（连同联系人、项目、跟进）" });
    if (!r.ok) return;
    expect("已不在" in r).toBe(false);
    expect(r.查).toMatchObject({ ok: true });
    expect(r.查.ok && r.查.状态).not.toBe("回收站里有");
    for (const [t, id] of [["customer", 张三], ["contact", 联系人], ["project", 项目], ["followUp", 记录]] as const) expect(await 回收站里(t, id)).toBe(false);
    expect((await prisma.customer.findUnique({ where: { id: 张三 } }))?.salesOwnerId).toBe(销售);
    expect(await prisma.auditLog.findMany({ where: { action: "restore" }, select: { userId: true, entity: true, entityId: true } })).toEqual([{ userId: 销售, entity: "Customer", entityId: 张三 }]);
    // 联系人的号撞上也一样（客户已经回来了，再点就按最新结论说）
    const 再 = await 从回收站捞回("手机号", "13900000001");
    expect(再).toMatchObject({ ok: true, 已不在: true, 提示: "这个号码已不在回收站里了（可能刚被别人捞回，或已彻底删除），按最新的查重结果来" });
  });

  it("客户还在、只删了带这个号的联系人：只捞回那位联系人", async () => {
    expect((await deleteContact(联系人)).ok).toBe(true);
    当(销售);
    expect(await 从回收站捞回("邮箱", "Z@x.com")).toMatchObject({ ok: true, 提示: "已从回收站捞回 1 位联系人" });
    expect(await 回收站里("contact", 联系人)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "restore", entity: "Contact", entityId: 联系人 } })).toBe(1);
  });

  it("一个号撞上两位删了的客户：第 2 位恢复不了（已并入别人）→ 整批回滚，第 1 位也不回来，报第几位和原因", async () => {
    const 王五 = (await prisma.customer.create({ data: { name: "王五", phone: "", salesOwnerId: 销售 } })).id;
    await prisma.contactMethod.create({ data: { customerId: 王五, kind: "phone", value: "13800000001", numberKey: "13800000001" } });
    await deleteCustomers([张三, 王五]);
    await prisma.entCustomerMerge.create({ data: { kind: "客户", fromId: 王五, intoId: 李四, status: "已合并", byUserId: 老板, fromName: "王五", detail: "{}" } });
    当(销售);
    const r = await 从回收站捞回("手机号", "13800000001");
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toMatch(/第 2 位.*已并入.*整批没恢复/);
    expect(await 回收站里("customer", 张三)).toBe(true);
    expect(await 回收站里("contact", 联系人)).toBe(true);
    expect(await 回收站里("project", 项目)).toBe(true);
    expect(await 回收站里("customer", 王五)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "restore" } })).toBe(0);
  });

  it("一个号撞上两位删了的客户：两位都恢复成功，审计 2 条", async () => {
    const 王五 = (await prisma.customer.create({ data: { name: "王五", phone: "", salesOwnerId: 销售 } })).id;
    await prisma.contactMethod.create({ data: { customerId: 王五, kind: "phone", value: "13800000001", numberKey: "13800000001" } });
    await deleteCustomers([张三, 王五]);
    当(销售);
    const r = await 从回收站捞回("手机号", "13800000001");
    expect(r).toMatchObject({ ok: true, 提示: "已从回收站捞回 2 位客户（连同联系人、项目、跟进）" });
    expect(await 回收站里("customer", 张三)).toBe(false);
    expect(await 回收站里("customer", 王五)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "restore" } })).toBe(2);
  });

  it("恢复后续抛错：仍返回成功，两位都已恢复，审计不漏", async () => {
    const 王五 = (await prisma.customer.create({ data: { name: "王五", phone: "", salesOwnerId: 销售 } })).id;
    await prisma.contactMethod.create({ data: { customerId: 王五, kind: "phone", value: "13800000001", numberKey: "13800000001" } });
    await deleteCustomers([张三, 王五]);
    当(销售);
    const 三态 = await import("@/lib/enterprise/tri-state-db");
    const 抛 = vi.spyOn(三态, "存沟通后重算三态").mockRejectedValue(new Error("后续炸了"));
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const r = await 从回收站捞回("手机号", "13800000001");
      expect(r).toMatchObject({ ok: true });
      expect(抛).toHaveBeenCalled();
      expect(警).toHaveBeenCalled();
    } finally { 抛.mockRestore(); 警.mockRestore(); }
    expect(await 回收站里("customer", 张三)).toBe(false);
    expect(await 回收站里("customer", 王五)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "restore" } })).toBe(2);
  });

  it("没设业务角色、只读管理员捞不了；号码不在回收站里不捞任何东西；格式不对当场说", async () => {
    await deleteCustomers([张三]);
    const 没角色 = (await prisma.user.create({ data: { email: "nobody", name: "没角色", title: "", role: "SALES", password: "x" } })).id;
    当(没角色);
    expect(await 从回收站捞回("手机号", "13800000001")).toEqual({ ok: false, error: "你还没有业务角色，不能改数据，请找总管理设置" });
    当(管员, "ADMIN");
    expect(await 从回收站捞回("手机号", "13800000001")).toEqual({ ok: false, error: 只读角色话 });
    expect(await 回收站里("customer", 张三)).toBe(true);
    当(销售);
    expect(await 从回收站捞回("手机号", "13800000002")).toMatchObject({ ok: true, 已不在: true, 提示: "这个号码已不在回收站里了（可能刚被别人捞回，或已彻底删除），按最新的查重结果来", 查: { 状态: "我的通讯录已有" } });
    expect(await 从回收站捞回("手机号", "1380000")).toMatchObject({ ok: false });
    expect(await 回收站里("customer", 张三)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "restore" } })).toBe(0);
  });
});

describe("不是企业版：照旧真删", () => {
  it("deleteCustomers 真删、联系人进未归属，清点不说回收站", async () => {
    mocks.企业版 = false;
    expect(await 删除前清点([李四])).toMatchObject({ 进回收站: false, 项目: 0 });
    expect(await deleteCustomers([李四])).toMatchObject({ ok: true, deleted: 1 });
    expect(await raw.customer.count()).toBe(1);
    expect(await 回收站列表动作()).toMatchObject({ ok: false });
    expect(await 能管回收站({ id: 老板, role: "ADMIN" })).toBe(false);
  });
});

describe("能力注册表 recycle-bin（底线层，P2-L3g）：无授权文件时和改前一模一样", () => {
  it("无授权（现状）：系统管理员照常看得到回收站；开关读出 false 也不关", async () => {
    mocks.企业版 = true;
    当(老板, "ADMIN");
    const 还原 = 注入开关读取(() => false);
    try {
      expect(await 回收站列表动作()).toMatchObject({ ok: true });
    } finally { 还原(); }
  });
  it("试验田授权 + 开关关：入口关了，软删本身（删了进回收站）不受影响", async () => {
    mocks.企业版 = true;
    当(老板, "ADMIN");
    const 还1 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: new Date().toISOString(), 试验田: true } }));
    const 还2 = 注入开关读取((k) => (k === "recycle-bin" ? false : undefined));
    try {
      expect(await 回收站列表动作()).toMatchObject({ ok: false, error: "回收站已关闭" });
      expect(await deleteCustomers([张三])).toMatchObject({ ok: true });
      expect(await raw.customer.count()).toBe(2);
    } finally { 还2(); 还1(); }
  });
});
