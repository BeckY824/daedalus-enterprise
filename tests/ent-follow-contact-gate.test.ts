/**
 * 沟通须有联系人（T-0727）：服务端总闸一条；每个入口「有联系人 / 没联系人 / 编辑老沟通」各一条。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-contact-gate-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { dayjs } from "@/lib/utils";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 查重领取记沟通 } from "@/lib/enterprise/dedupe-claim";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 要问联系人, 卡上记进程, 刚记过一样的沟通, 页上记进程, 刚记过一样的话 } from "@/packs/feishu/lib/feishu-contact-pick";

const 负责人 = "cg_owner";
const 我 = { id: 负责人, role: "SALES", name: 负责人 };
let 客户: string, 项目: string, 序 = 0;
const 基 = Date.now();
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(基);
const 作为 = <T,>(f: () => Promise<T>) => {
  登录.user = { ...登录.user, id: 负责人, name: 负责人, email: `${负责人}@x.com` };
  return 以谁的身份(负责人, f);
};
const 联系人 = async (name: string) => (await raw.contact.create({ data: { customerId: 客户, name } })).id;
const 话 = () => `和对方确认了交付周期与报价细节，第 ${++序} 次`;
const 时 = () => new Date(基 - 60_000).toISOString();
const 一条 = (补: Record<string, unknown> = {}) => ({ customerId: 客户, type: "PHONE", title: "", content: 话(), status: "已完成", occurredAt: 时(), ...补 });
const 记 = (补: Record<string, unknown> = {}) => 作为(() => saveFollowUp(一条(补) as never));
const 沟通们 = () => raw.followUp.findMany({ orderBy: { createdAt: "asc" } });
const 老沟通 = async () => (await raw.followUp.create({ data: { customerId: 客户, ownerId: 负责人, type: "PHONE", title: "", content: "以前记的、没有联系人的一次通话", status: "已完成", occurredAt: new Date(基 - 3600_000), createdAt: new Date(基) } })).id;
const 计划 = async () => (await raw.followPlan.create({ data: { customerId: 客户, ownerId: 负责人, subject: "回访", method: "电话沟通", plannedAt: new Date(基) } })).id;

/** 四个入口各按自己交给服务端的样子来一遍 */
const 入口们: [string, (contactId?: string) => Promise<{ ok: boolean }>][] = [
  ["客户页直记框", (contactId) => 记({ type: "OTHER", projectId: 项目, ...(contactId ? { contactId } : {}) })],
  ["计划完成", async (contactId) => { const id = await 计划(); return 记({ projectId: 项目, 附带: { tasks: [], 完成计划: id }, ...(contactId ? { contactId } : {}) }); }],
  ["AI 提议卡（首页 / X³ / 飞书写入链）", (contactId) => 作为(() => applyProposal({ id: `p${++序}`, kind: "add_followup", customerId: 客户, customerName: "QA-甲", reason: "测试", type: "PHONE", title: "", content: 话(), occurredAt: 时(), ...(contactId ? { contactId } : {}) } as never))],
];

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "FollowUpProject", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 负责人, email: `${负责人}@x.com`, name: 负责人, password: "x", role: "SALES" } });
  await raw.entMember.create({ data: { userId: 负责人, bizRole: "sales" } });
  for (const [id, bizRole] of [["cg_other", "sales"], ["cg_admin", "admin"], ["cg_mkt", "marketing"]]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: id, bizRole } });
  }
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
});

beforeEach(async () => {
  for (const t of ["CustomerPool", "EntProjectNote", "InboundCommunicationIngest", "FollowUpProject", "FollowUp", "Task", "FollowPlan", "ProjectNodeLog", "ProjectMember", "Project", "Contact", "AuditLog", "Customer"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  客户 = (await raw.customer.create({ data: { name: "QA-甲", phone: "13800004101", salesOwnerId: 负责人, creator: { create: { userId: 负责人 } } } })).id;
  项目 = (await raw.project.create({ data: { name: "甲项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求", nextStepText: "回个价", nextStepAt: dayjs(基).add(3, "day").toDate() } })).id;
  忘掉企业版范围();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("沟通须有联系人：总闸", () => {
  it("两位联系人没选：不存，回清单；一位：默认带上；没项目：先说建项目，有项目才说先加联系人；待办不管", async () => {
    await raw.project.deleteMany();
    // 总控定的先后：项目这一关在前，过了才说联系人
    expect(await 记()).toMatchObject({ ok: false, error: "这位客户还没有项目，先建一个项目再记沟通" });
    const 有项目 = await raw.project.create({ data: { name: "丁项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求" } });
    expect(await 记()).toMatchObject({ ok: false, error: expect.stringContaining("先加联系人"), 缺联系人: { 联系人们: [], 项目们: [{ id: 有项目.id }] } });
    await raw.project.deleteMany();
    expect(await 记({ type: "TASK" })).toMatchObject({ ok: true });
    await raw.followUp.deleteMany();
    const 甲 = await 联系人("王一");
    const p = await raw.project.create({ data: { name: "乙项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求" } });
    expect(await 记({ projectId: p.id })).toMatchObject({ ok: true });
    expect((await 沟通们())[0].contactId).toBe(甲);
    await 联系人("李二");
    const 回 = await 记({ projectId: p.id });
    expect(回).toMatchObject({ ok: false, 缺联系人: { 项目们: [{ id: p.id }] } });
    expect(await 沟通们()).toHaveLength(1);
  });
});

describe.each(入口们)("%s", (_名, 走) => {
  it("有联系人：存成沟通并带上他", async () => {
    await 联系人("王一");
    const 乙 = await 联系人("李二");
    const r = await 走(乙);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
  });
  it("没联系人：不存，计划不勾，回清单", async () => {
    await 联系人("王一");
    await 联系人("李二");
    const r = await 走();
    expect(r).toMatchObject({ ok: false });
    expect((r as { 缺联系人?: { 联系人们: unknown[] } }).缺联系人?.联系人们).toHaveLength(2);
    expect(await 沟通们()).toHaveLength(0);
    expect(await raw.followPlan.count({ where: { done: true } })).toBe(0);
  });
  it("编辑老沟通：没有联系人照样能改", async () => {
    const id = await 老沟通(); // 记的是刚刚，限时改窗口内
    expect(await 记({ id, content: "以前记的那次通话，补一句结论" })).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: null, content: "以前记的那次通话，补一句结论" }]);
  });
});

describe("飞书转发卡", () => {
  const 入站 = async () => (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `m${++序}`, senderExternalId: 负责人, status: "draft", customerId: 客户, rawContent: "{}", draftJson: "{}" } })).id;
  it("有联系人（只有一位）：不问，照旧走写入链", async () => {
    await 联系人("王一");
    const id = await 入站();
    expect(await 作为(() => 要问联系人(我 as never, id, 客户))).toBeNull();
  });
  it("没联系人：问；点记为项目进程 = 记一条进程、不记沟通、行标已看，连点只记一条", async () => {
    await 联系人("王一");
    await 联系人("李二");
    const id = await 入站();
    const 问 = await 作为(() => 要问联系人(我 as never, id, 客户));
    expect(问?.联系人).toMatchObject({ 客户id: 客户, 进程项目们: [{ id: 项目 }] });
    const 态 = { 要点: "对方说下周定", 条: null, 联系人: 问!.联系人 } as never;
    expect(await 作为(() => 卡上记进程(我 as never, id, 态, 客户, 0))).toMatchObject({ 态: { 终: "进程" } });
    expect(await 作为(() => 卡上记进程(我 as never, id, 态, 客户, 0))).toHaveProperty("败");
    expect(await raw.entProjectNote.findMany()).toMatchObject([{ projectId: 项目, content: "对方说下周定" }]);
    expect(await 沟通们()).toHaveLength(0);
    expect((await raw.inboundCommunicationIngest.findUnique({ where: { id } }))?.status).toBe("seen");
  });
  const 消息 = async (status: string, 补: Record<string, unknown> = {}) => (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `m${++序}`, senderExternalId: "ou_me", status, customerId: 客户, rawContent: "{}", draftJson: JSON.stringify({ 文: "对方说下周定", 卡: null }), ...补 } })).id;
  it("内容一样的两条消息记到同一联系人：10 分钟内先问一句；换联系人、过了 10 分钟不问", async () => {
    await raw.user.update({ where: { id: 负责人 }, data: { feishuOpenId: "ou_me" } });
    const 王 = await 联系人("王一");
    const 李 = await 联系人("李二");
    const f = await raw.followUp.create({ data: { customerId: 客户, contactId: 王, ownerId: 负责人, type: "OTHER", title: "", content: "对方说下周定", status: "已完成", occurredAt: new Date() } });
    await 消息("confirmed", { followUpId: f.id });
    const id = await 消息("draft");
    const 问 = (人: string, 现在?: Date) => 作为(() => 刚记过一样的沟通(我 as never, id, 客户, undefined, 人, 现在));
    expect(await 问(王)).toBe(true);
    expect(await 问(李)).toBe(false);
    expect(await 问(王, new Date(Date.now() + 11 * 60_000))).toBe(false);
  });
  it("内容一样的两条消息记成进程：第二条先问，确认了照记", async () => {
    await raw.user.update({ where: { id: 负责人 }, data: { feishuOpenId: "ou_me" } });
    await 联系人("王一");
    await 联系人("李二");
    const 记进程 = (id: string, 再记 = false) => 作为(() => 页上记进程(我 as never, id, 客户, 项目, {}, 再记));
    expect(await 记进程(await 消息("draft"))).toMatchObject({ ok: true });
    const id = await 消息("draft");
    expect(await 记进程(id)).toEqual({ ok: false, error: 刚记过一样的话, 重复: true });
    expect(await raw.entProjectNote.count()).toBe(1);
    expect(await 记进程(id, true)).toMatchObject({ ok: true });
    expect(await raw.entProjectNote.count()).toBe(2);
  });
  it("编辑老沟通（卡上按勾选更新走的同一个保存）：不拦", async () => {
    await 联系人("王一");
    await 联系人("李二");
    const id = await 老沟通(); // 记的是刚刚，限时改窗口内
    expect(await 记({ id, content: "按勾选重出的要点" })).toMatchObject({ ok: true });
  });
});

// 总控定：没权限的人、公海客户记沟通，先说「只读」「先领取」那句，过了这些才说联系人
describe("提示先后：只读、先领取在联系人之前（客户没有联系人）", () => {
  const 换人 = async <T,>(id: string, f: (u: typeof 我) => Promise<T>) => {
    const u = { id, role: "SALES", name: id };
    Object.assign(登录.user, u, { email: `${id}@x.com` });
    忘掉企业版范围();
    return 以谁的身份(id, () => f(u));
  };
  const 进公海 = async (项目负责人?: string) => {
    await raw.project.deleteMany({});
    await raw.customer.update({ where: { id: 客户 }, data: { salesOwnerId: "cg_other" } });
    await raw.customerPool.create({ data: { customerId: 客户, userId: "cg_other" } });
    if (项目负责人) 项目 = (await raw.project.create({ data: { name: "丙项目", customerId: 客户, ownerId: 项目负责人, creatorId: 项目负责人, phase: "商机", node: "明确需求" } })).id;
  };
  const 存 = (id: string, 补: Record<string, unknown> = {}) => 换人(id, () => saveFollowUp(一条(补) as never)) as Promise<{ ok: boolean; error?: string; 缺联系人?: unknown }>;
  const 没记没领 = async () => { expect(await 沟通们()).toHaveLength(0); expect(await raw.customerPool.count()).toBe(1); };

  it("管理员（只读）对没进公海的客户：说项目那句（不是负责人或组员），不说联系人", async () => {
    const r = await 存("cg_admin");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("你都不是负责人或组员") });
    expect(r.缺联系人).toBeUndefined();
    expect(await 沟通们()).toHaveLength(0);
  });
  it("公海客户、能领、没有能记的项目：说先领取", async () => {
    await 进公海();
    const r = await 存(负责人);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("先点「领取」") });
    expect(r.缺联系人).toBeUndefined();
    await 没记没领();
  });
  it("公海客户、角色领不了：说领不了", async () => {
    await 进公海();
    const r = await 存("cg_mkt");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不能领") });
    expect(r.缺联系人).toBeUndefined();
    await 没记没领();
  });
  it("公海客户、只读的人：说只读", async () => {
    await 进公海();
    expect(await 存("cg_admin")).toMatchObject({ ok: false, error: "管理员只能看，不能改任何数据" });
    await 没记没领();
  });
  it("公海客户、能领、自己有在推项目：这几道过了才说联系人，拦下不顺手领走", async () => {
    await 进公海(负责人);
    const r = await 存(负责人);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("先加联系人"), 缺联系人: { 联系人们: [] } });
    await 没记没领();
  });
  it("项目设的联系人删掉以后再记：不挂到删掉的人身上；剩一位就带上，剩几位就让人选", async () => {
    const 甲 = await 联系人("甲联"), 乙 = await 联系人("乙联");
    await raw.project.update({ where: { id: 项目 }, data: { contactId: 甲 } });
    await raw.contact.update({ where: { id: 甲 }, data: { deletedAt: new Date(基) } });
    const 项目上记 = () => 作为(() => 记项目沟通(登录.user as never, 项目, { type: "PHONE", content: 话(), occurredAt: 时(), 阶段: "商机", 下一步: "回个价", 下一步时间: dayjs(基).add(2, "day").format("YYYY-MM-DD HH:mm") } as never));
    expect(await 项目上记()).toMatchObject({ ok: true });
    expect((await 沟通们()).map((f) => f.contactId)).toEqual([乙]);
    await 联系人("丙联");
    expect(await 项目上记()).toMatchObject({ ok: false, 缺联系人: { 联系人们: [{ name: "乙联" }, { name: "丙联" }] } });
  });
  it("查重领取挂到原有项目：项目设的联系人删掉了，剩一位挂那一位；剩几位记成进程，领取不挡", async () => {
    const 甲 = await 联系人("甲联"), 乙 = await 联系人("乙联");
    await raw.project.update({ where: { id: 项目 }, data: { contactId: 甲 } });
    await raw.contact.update({ where: { id: 甲 }, data: { deletedAt: new Date(基) } });
    const 领着记 = () => 作为(() => prisma.$transaction((tx) => 查重领取记沟通(tx as never, 负责人, 项目, { type: "PHONE", method: null, initiator: null, content: 话(), occurredAt: new Date(基 - 60_000), nextStepText: null, nextStepAt: null } as never, new Date(基), false)));
    expect(await 领着记()).not.toBe("");
    expect((await 沟通们()).map((f) => f.contactId)).toEqual([乙]);
    await 联系人("丙联");
    expect(await 领着记()).toBe("");
    expect(await 沟通们()).toHaveLength(1);
  });
  it("项目页记沟通：只读的人说只读，不说联系人", async () => {
    const r = await 换人("cg_admin", (u) => 记项目沟通(u as never, 项目, { type: "PHONE", content: 话() } as never));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("只") });
    expect(r).not.toHaveProperty("缺联系人");
  });
});
