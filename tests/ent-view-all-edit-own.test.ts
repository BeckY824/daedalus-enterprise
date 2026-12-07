/**
 * E-1005（Even 12-07 定案，不做开关）：客户负责人看得到客户名下全部待办和计划的内容，但只能勾选、编辑、删除自己名下的，别人的只能看。
 * 服务端每个写入口一条「客户负责人动同事的 → 拒、库不变」、一条「本人的 → 成」；系统管理员、非客户负责人的角色照旧。
 * 真库、真组织架构。时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-e1005-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 只能动自己的话 } from "@/lib/enterprise/follow-perm";
import { 是同事名下的 } from "@/lib/enterprise/colleague-item";
import { savePlan, deletePlan, completePlan, saveFollowUp, 撤销记一笔, saveTask, toggleTask, deleteTask, deleteFollowUp } from "@/app/(app)/customers/[id]/actions";

const 销售A = "e1005_a";
const 销售B = "e1005_b";
const 销管 = "e1005_mgr";
const 总管 = "e1005_boss";
const 角色: Record<string, string> = { [销售A]: "SALES", [销售B]: "SALES", [销管]: "SALES", [总管]: "ADMIN" };
let 甲: string; // 销售A 负责的客户
let 丙: string; // 系统管理员（总管）负责的客户
let 丁: string; // 销售管理（销管）自己负责的客户，下属销售A、B 在上面有事项
let B项目: string;
let 戊: string; // 销售A 负责的客户，在推项目也是销售A 负责（记沟通要项目组员，顺手完成计划要能记沟通）
const 基准 = Date.now();

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
async function 排(customerId: string, subject: string, ownerId: string, projectId: string | null = null) {
  return (await raw.followPlan.create({ data: { customerId, ownerId, subject, method: "PHONE", plannedAt: new Date(基准 + 31 * 864e5), projectId } })).id;
}
async function 办(customerId: string, title: string, ownerId: string) {
  return (await raw.task.create({ data: { customerId, ownerId, title, dueAt: new Date(基准 + 31 * 864e5) } })).id;
}
const 计划在 = async (id: string) => (await raw.followPlan.findUnique({ where: { id } })) != null;
const 待办在 = async (id: string) => (await raw.task.findUnique({ where: { id } })) != null;
const 改计划 = (customerId: string, id: string, subject: string) => ({ id, customerId, subject, plannedAt: new Date(基准 + 40 * 864e5).toISOString(), method: "PHONE" });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 总管, bizRole: "director" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-全看客户甲", phone: "13800005101", salesOwnerId: 销售A } })).id;
  丙 = (await raw.customer.create({ data: { name: "QA-全看客户丙", phone: "13800005102", salesOwnerId: 总管 } })).id;
  丁 = (await raw.customer.create({ data: { name: "QA-全看客户丁", phone: "13800005103", salesOwnerId: 销管 } })).id;
  B项目 = (await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } })).id;
  戊 = (await raw.customer.create({ data: { name: "QA-全看客户戊", phone: "13800005104", salesOwnerId: 销售A } })).id;
  await raw.project.create({ data: { name: "QA-A的项目", customerId: 戊, ownerId: 销售A, creatorId: 销售A } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("P-看-22 客户负责人动同事名下的待办：拒、库不变", () => {
  it("勾选 toggleTask", async () => {
    const id = await 办(甲, "同事甲的待办-勾", 销售B);
    const r = await 以(销售A, () => toggleTask(id, true));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(只能动自己的话);
    expect((await raw.task.findUnique({ where: { id } }))!.done).toBe(false);
  });
  it("编辑 saveTask", async () => {
    const id = await 办(甲, "同事甲的待办-改", 销售B);
    const r = await 以(销售A, () => saveTask({ id, customerId: 甲, title: "被改了", dueAt: new Date(基准 + 40 * 864e5).toISOString() }));
    expect(r.ok).toBe(false);
    expect((await raw.task.findUnique({ where: { id } }))!.title).toBe("同事甲的待办-改");
  });
  it("删除 deleteTask", async () => {
    const id = await 办(甲, "同事甲的待办-删", 销售B);
    const r = await 以(销售A, () => deleteTask(id));
    expect(r.ok).toBe(false);
    expect(await 待办在(id)).toBe(true);
  });
});

describe("客户负责人动自己名下的待办：成", () => {
  it("勾选、编辑、删除", async () => {
    const id = await 办(甲, "我的待办", 销售A);
    expect((await 以(销售A, () => toggleTask(id, true))).ok).toBe(true);
    expect((await raw.task.findUnique({ where: { id } }))!.done).toBe(true);
    expect((await 以(销售A, () => saveTask({ id, customerId: 甲, title: "我改的", dueAt: new Date(基准 + 40 * 864e5).toISOString() }))).ok).toBe(true);
    expect((await 以(销售A, () => deleteTask(id))).ok).toBe(true);
    expect(await 待办在(id)).toBe(false);
  });
});

describe("P-看-22 客户负责人动同事名下的计划（含挂在同事项目上的、没挂项目的）：拒、库不变", () => {
  for (const [名, 项目] of [["没挂项目", null], ["挂同事项目", "B"]] as const) {
    it(`${名}：编辑 savePlan`, async () => {
      const id = await 排(甲, `同事计划-改-${名}`, 销售B, 项目 && B项目);
      const r = await 以(销售A, () => savePlan(改计划(甲, id, "被改了")));
      expect(r.ok).toBe(false);
      expect((await raw.followPlan.findUnique({ where: { id } }))!.subject).toBe(`同事计划-改-${名}`);
    });
    it(`${名}：删除 deletePlan`, async () => {
      const id = await 排(甲, `同事计划-删-${名}`, 销售B, 项目 && B项目);
      expect((await 以(销售A, () => deletePlan(id))).ok).toBe(false);
      expect(await 计划在(id)).toBe(true);
    });
    it(`${名}：勾选 completePlan，完成与撤销都拒`, async () => {
      const id = await 排(甲, `同事计划-完成-${名}`, 销售B, 项目 && B项目);
      const r = await 以(销售A, () => completePlan(id));
      expect(r.ok).toBe(false);
      if (!r.ok && 项目 == null) expect(r.error).toBe(只能动自己的话);
      expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
      await raw.followPlan.update({ where: { id }, data: { done: true, doneAt: new Date() } });
      expect((await 以(销售A, () => completePlan(id, false))).ok).toBe(false);
      expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(true);
    });
    it(`${名}：顺手完成 saveFollowUp 带完成计划`, async () => {
      const id = await 排(甲, `同事计划-顺手-${名}`, 销售B, 项目 && B项目);
      const r = await 以(销售A, () => saveFollowUp({
        customerId: 甲, type: "PHONE", content: "电话沟通了下一步安排，客户确认了时间", status: "已完成",
        occurredAt: new Date().toISOString(), 附带: { tasks: [], 完成计划: id },
      }));
      expect(r.ok).toBe(false);
      expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
    });
    it(`${名}：撤销记一笔，计划id 是同事的，被拒、沟通还在`, async () => {
      const 沟通 = (await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "PHONE", title: "", content: "刚记的沟通内容", status: "已完成", occurredAt: new Date() } })).id;
      const id = await 排(甲, `同事计划-撤销-${名}`, 销售B, 项目 && B项目);
      await raw.followPlan.update({ where: { id }, data: { done: true, doneAt: new Date() } });
      const r = await 以(销售A, () => 撤销记一笔({ customerId: 甲, 跟进id: 沟通, 计划id: id }));
      expect(r.ok).toBe(false);
      expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(true);
      expect(await raw.followUp.findUnique({ where: { id: 沟通 } })).not.toBeNull();
    });
  }
});

describe("P-看-22 客户负责人动自己名下的计划：成", () => {
  it("编辑、勾选、删除（没挂项目的、挂在同事项目上的都一样）", async () => {
    for (const 项目 of [null, B项目]) {
      const a = await 排(甲, "我的计划", 销售A, 项目);
      expect((await 以(销售A, () => savePlan(改计划(甲, a, "我改的")))).ok).toBe(true);
      expect((await raw.followPlan.findUnique({ where: { id: a } }))!.subject).toBe("我改的");
      expect((await 以(销售A, () => completePlan(a))).ok).toBe(true);
      const c = await 排(甲, "我的计划三", 销售A, 项目);
      expect((await 以(销售A, () => deletePlan(c))).ok).toBe(true);
      expect(await 计划在(c)).toBe(false);
    }
  });
  it("顺手完成：记沟通本身要项目组员（P-沟通-03），所以放在自己也是项目负责人的客户上", async () => {
    const b = await 排(戊, "我的计划二", 销售A);
    const r = await 以(销售A, () => saveFollowUp({
      customerId: 戊, type: "PHONE", content: "电话沟通了下一步安排，客户确认了时间二", status: "已完成",
      occurredAt: new Date().toISOString(), 附带: { tasks: [], 完成计划: b },
    }));
    expect(r.ok).toBe(true);
    expect((await raw.followPlan.findUnique({ where: { id: b } }))!.done).toBe(true);
  });
});

describe("系统管理员（负责的客户上）照旧能动同事名下的", () => {
  it("勾选、删除待办；编辑、勾选、删除计划都不是「只能看」话", async () => {
    const t = await 办(丙, "同事乙的待办", 销售B);
    const p = await 排(丙, "同事乙的计划", 销售B);
    const 结果 = [
      await 以(总管, () => toggleTask(t, true)),
      await 以(总管, () => savePlan(改计划(丙, p, "管理员改"))),
      await 以(总管, () => completePlan(p)),
      await 以(总管, () => deleteTask(t)),
      await 以(总管, () => deletePlan(p)),
    ];
    for (const r of 结果) if (!r.ok) expect(r.error).not.toBe(只能动自己的话);
    expect(结果.every((r) => r.ok)).toBe(true);
  });
});

describe("不是客户负责人的角色行为不变（只看，不进「只能动自己的」这一道）", () => {
  it("销售管理（上级）动 A 客户上同事的待办：回的话不是「只能看」话", async () => {
    const id = await 办(甲, "同事丙的待办", 销售B);
    const r = await 以(销管, () => toggleTask(id, true));
    if (!r.ok) expect(r.error).not.toBe(只能动自己的话);
    // 成不成都明确核库：不是客户负责人，不进这一道，库里 done 以服务端结果为准
    expect((await raw.task.findUnique({ where: { id } }))!.done).toBe(r.ok);
  });
});

describe("P-看-22 P-看-23 E-1005 销售管理自己负责的客户上：下属名下的勾不得（服务端拒）、页面「可勾」为假", () => {
  const 页面可勾 = (我id: string, 事项负责人id: string, 客户负责人id: string, 客户在公海 = false, 我是系统管理员 = false) =>
    !是同事名下的({ 我id, 事项负责人id, 客户负责人id, 客户在公海, 我是系统管理员 });
  it("复盘页 / 计划页同一判定：下属事项不可勾；自己的、公海、系统管理员的可勾", () => {
    expect(页面可勾(销管, 销售A, 销管)).toBe(false);
    expect(页面可勾(销管, 销管, 销管)).toBe(true);
    expect(页面可勾(销管, 销售A, 销管, true)).toBe(true);
    expect(页面可勾(销管, 销售A, 销售B)).toBe(true);
    expect(页面可勾(总管, 销售A, 总管, false, true)).toBe(true);
  });
  it("服务端勾下属待办被拒、库不变；勾自己的待办成", async () => {
    const 他 = await 办(丁, "丁上下属待办", 销售A);
    const r = await 以(销管, () => toggleTask(他, true));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(只能动自己的话);
    expect((await raw.task.findUnique({ where: { id: 他 } }))!.done).toBe(false);
    const 己 = await 办(丁, "丁上自己待办", 销管);
    expect((await 以(销管, () => toggleTask(己, true))).ok).toBe(true);
    expect((await raw.task.findUnique({ where: { id: 己 } }))!.done).toBe(true);
  });
  it("服务端勾下属计划被拒、库不变", async () => {
    const id = await 排(丁, "丁上下属计划", 销售B);
    const r = await 以(销管, () => completePlan(id));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(只能动自己的话);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
  });
});

describe("P-看-22 跟进顺带的待办只认原跟进负责人名下的", () => {
  it("同标题同时间的同事待办不被连带删", async () => {
    const 时间 = new Date(基准 + 50 * 864e5);
    const 同事 = (await raw.task.create({ data: { customerId: 甲, ownerId: 销售B, title: "P-看-22 同名提醒", dueAt: 时间, createdAt: new Date(基准 - 864e5) } })).id;
    const 我的 = (await raw.task.create({ data: { customerId: 甲, ownerId: 销售A, title: "P-看-22 同名提醒", dueAt: 时间 } })).id;
    const 跟进 = (await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "REMIND", title: "P-看-22 同名提醒", content: "P-看-22 同名提醒", status: "待处理", dueAt: 时间, occurredAt: new Date() } })).id;
    const r = await 以(总管, () => deleteFollowUp(跟进, 甲));
    expect(r.ok).toBe(true);
    expect(await 待办在(同事)).toBe(true);
    expect(await 待办在(我的)).toBe(false);
  });
});
