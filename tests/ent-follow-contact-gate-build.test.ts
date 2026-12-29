/**
 * 沟通须有联系人（T-0727）：建项目 / 转项目带的那句话只定「算沟通还是项目进程」，不挡建项目。
 * 客户没有联系人 = 记进程；一位或主联系人默认带上；几位都不是主联系人 = 回清单，点一位或记进程。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { 北京日 } from "./helpers/beijing-date";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-contact-gate-build-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
// 老线索表的两条转项目路在企业版项目模式下一进门就拦（X-88）；这里把那道门放开，钉住门后的闸
vi.mock("@/lib/enterprise/project-only", async (原) => ({ ...(await 原<object>()), 只用项目挡老入口: async () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { dayjs } from "@/lib/utils";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { mergeLeadInto } from "@/app/(app)/leads/actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 线索建项目 } from "@/lib/project/from-lead";
import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions";
import { 查重领取记沟通 } from "@/lib/enterprise/dedupe-claim";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 改项目 } from "@/lib/project/db";
import { 记成进程提示 } from "@/lib/enterprise/follow-contact-gate-words";

const 负责人 = "cb_owner", 别人 = "cb_other";
let 客户: string, 序 = 0;
const 基 = Date.now();
/** 永远没到期的那一天，由固定时刻推算 */
const 很远 = 北京日(new Date(32_472_144_000_000));
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(基);
const 作为 = <T,>(f: () => Promise<T>, 谁 = 负责人) => {
  登录.user = { ...登录.user, id: 谁, name: 谁, email: `${谁}@x.com` };
  return 以谁的身份(谁, f);
};
const 联系人 = async (name: string, 补: Record<string, unknown> = {}) => (await raw.contact.create({ data: { customerId: 客户, name, ...补 } })).id;
const 话 = () => `和对方确认了交付周期与报价细节，第 ${++序} 次`;
const 时 = () => new Date(基 - 60_000).toISOString();
const 下次 = () => dayjs(基).add(3, "day").format("YYYY-MM-DD HH:mm");
const 跟进稿 = () => ({ type: "PHONE", content: 话(), occurredAt: 时(), 节点: "潜客培育", 下一步: "周内回价", 下一步时间: 下次() });
const 建 = (补: Record<string, unknown> = {}) => 作为(() => 给客户建项目({ customerId: 客户, 项目: { name: `项目${++序}`, ownerId: 负责人, 业务线: "内贸" }, 跟进: 跟进稿(), ...补 } as never));
const 沟通们 = () => raw.followUp.findMany();
const 进程们 = () => raw.entProjectNote.findMany();
const 最近跟进 = async () => (await raw.customer.findUnique({ where: { id: 客户 } }))!.lastFollowAt;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "FollowUpProject", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [负责人, 别人]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: id, bizRole: "sales" } });
  }
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  await raw.channel.create({ data: { name: "展会", channelOwnerId: 负责人 } });
});

beforeEach(async () => {
  for (const t of ["EntProjectNote", "FollowUpProject", "FollowUp", "Task", "FollowPlan", "ProjectNodeLog", "ProjectMember", "Project", "Lead", "ContactCustomer", "Contact", "AuditLog", "Customer"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  客户 = (await raw.customer.create({ data: { name: "QA-甲公司", phone: "", salesOwnerId: 负责人, creator: { create: { userId: 负责人 } } } })).id;
  忘掉企业版范围();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

/** 那句话记成了进程：项目建好、下一步照留、不记沟通、客户最近跟进时间不动 */
const 记成了进程 = async () => {
  const [p] = await raw.project.findMany();
  expect(await 进程们()).toMatchObject([{ projectId: p.id, kind: "下一步", ownerId: 负责人 }]);
  expect(p).toMatchObject({ nextStepText: "周内回价" });
  expect(p.nextStepAt).not.toBeNull();
  expect(await 沟通们()).toHaveLength(0);
  expect(await 最近跟进()).toBeNull();
};

describe("客户页建项目带首条", () => {
  it("客户没有联系人：项目照建，那句话记进程，成功提示说清", async () => {
    expect(await 建()).toMatchObject({ ok: true, 提示: expect.stringContaining(记成进程提示) });
    await 记成了进程();
  });
  it("只有一位联系人（不是主要的）：默认带上，记沟通", async () => {
    const 甲 = await 联系人("王一");
    expect(await 建()).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 甲 }]);
    expect(await 进程们()).toHaveLength(0);
  });
  it("几位联系人、有主要的：默认带主要的", async () => {
    await 联系人("王一");
    const 主 = await 联系人("李二", { isPrimary: true });
    expect(await 建()).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 主 }]);
  });
  it("几位都不是主要的：回清单什么都不建；点一位就记沟通", async () => {
    await 联系人("王一");
    const 乙 = await 联系人("李二");
    const r = await 建();
    expect(r).toMatchObject({ ok: false });
    expect((r as { 缺联系人?: { 联系人们: unknown[] } }).缺联系人?.联系人们).toHaveLength(2);
    expect(await raw.project.count()).toBe(0);
    expect(await 建({ 联系人Id: 乙 })).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
  });
  it("几位都不是主要的：点「记为项目进程」照建项目", async () => {
    await 联系人("王一");
    await 联系人("李二");
    expect(await 建({ 记进程: true })).toMatchObject({ ok: true });
    await 记成了进程();
  });
});

describe("X³ 新线索卡记到已有客户（走建项目）", () => {
  const 卡 = () => ({ id: `c${++序}`, kind: "add_lead", customerName: "QA-甲公司", name: "QA-甲公司", contact: "", phone: "13800004102", source: "展会", status: "", remark: 话(), reason: "测试", 分配方式: 4, 业务线: "内贸", 节点: "潜客培育", 明确回复: false, 下一步: "周内回价", nextAt: 下次() });
  const 确认 = (选: Record<string, unknown> = {}) => { const c = 卡(); return 作为(() => applyProposal(c as never, { 记到客户: 客户, ...选 } as never)); };
  it("客户没有联系人：项目照建，记进程", async () => {
    const r = await 确认();
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 进程们()).toHaveLength(1);
    expect(await 沟通们()).toHaveLength(0);
  });
  it("几位都不是主要的：回清单；点一位或记进程", async () => {
    await 联系人("王一");
    const 乙 = await 联系人("李二");
    expect(await 确认()).toMatchObject({ ok: false, 缺联系人: { 联系人们: expect.any(Array) } });
    expect(await raw.project.count()).toBe(0);
    expect(await 确认({ 首联: { 联系人Id: 乙 } })).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
  });
});

describe("X³ 项目卡记沟通", () => {
  it("客户没有联系人：记成项目进程，卡上写的下一步并进正文", async () => {
    const p = await raw.project.create({ data: { name: "甲项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求" } });
    const r = await 作为(() => applyProposal({ id: `c${++序}`, kind: "project_followup", customerId: 客户, customerName: "QA-甲公司", targetId: p.id, targetName: "甲项目", type: "PHONE", content: 话(), 下一步: "周内回价", 下一步时间: 下次(), 要卡点: false, reason: "测试" } as never));
    expect(r).toMatchObject({ ok: true, 提示: expect.stringContaining(记成进程提示) });
    expect(await 进程们()).toMatchObject([{ projectId: p.id, content: expect.stringContaining("下一步计划：周内回价") }]);
    expect(await 沟通们()).toHaveLength(0);
  });
  it("项目没有主联系人、客户有几位：卡上点的那位确认时带得进去", async () => {
    await 联系人("王一");
    const 乙 = await 联系人("李二");
    const p = await raw.project.create({ data: { name: "乙项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求" } });
    const r = await 作为(() => applyProposal({ id: `c${++序}`, kind: "project_followup", customerId: 客户, customerName: "QA-甲公司", targetId: p.id, targetName: "乙项目", type: "PHONE", contactId: 乙, content: 话(), 下一步: "周内回价", 下一步时间: `${很远} 09:00`, reason: "r" } as never));
    expect(r).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
  });
  it("卡上带的联系人出卡后被删：还有别人就让人重选（剩一位、项目另设了别人也不替人换），一位不剩记成进程；卡上和确认一个口径（T-1583）", async () => {
    const 甲 = await 联系人("王一"), 乙 = await 联系人("李二"), 丙 = await 联系人("赵三");
    const p = await raw.project.create({ data: { name: "丙项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "商机", node: "明确需求", contactId: 乙 } });
    const 删 = (id: string) => raw.contact.update({ where: { id }, data: { deletedAt: new Date(基) } });
    const 卡上 = (选 = 甲) => 作为(() => 读联系人闸("", "PHONE", 选, p.id, true));
    const 确认 = (选 = 甲, 补: Record<string, unknown> = {}) => 作为(() => applyProposal({ id: `c${++序}`, kind: "project_followup", customerId: 客户, customerName: "QA-甲公司", targetId: p.id, targetName: "丙项目", type: "PHONE", contactId: 选, content: 话(), 下一步: "周内回价", 下一步时间: `${很远} 09:00`, reason: "r", ...补 } as never));
    await 删(甲);
    expect(await 卡上()).toMatchObject({ ok: false, 缺联系人: { 联系人们: [{ id: 乙 }, { id: 丙 }] } });
    expect(await 确认()).toMatchObject({ ok: false, error: expect.stringContaining("重新选一位") });
    expect(await 确认(甲, { 售后回访: true })).toMatchObject({ ok: false, error: expect.stringContaining("重新选一位") });
    await 删(丙);
    expect(await 卡上()).toMatchObject({ ok: false, 缺联系人: { 联系人们: [{ id: 乙 }] } });
    expect(await 确认()).toMatchObject({ ok: false });
    expect(await 沟通们()).toHaveLength(0);
    expect(await 卡上(乙)).toMatchObject({ ok: true, contactId: 乙 });
    expect(await 确认(乙)).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
    await 删(乙);
    expect(await 卡上()).toMatchObject({ ok: false, 缺联系人: { 联系人们: [] } });
    expect(await 确认()).toMatchObject({ ok: true, 提示: expect.stringContaining(记成进程提示) });
    expect(await 沟通们()).toHaveLength(1);
  });
});

describe("线索转项目首条", () => {
  const 建项目 = async (补: Record<string, unknown> = {}) => {
    const lead = await raw.lead.create({ data: { name: "QA-甲公司", ownerId: 负责人 } });
    return raw.$transaction((tx) => 线索建项目(tx, { 线索名: lead.name, leadId: lead.id, customerId: 客户, ownerId: 负责人, creatorId: 负责人, 分配方式: null, 跟进: { type: "PHONE", content: 话(), occurredAt: new Date(基 - 60_000), nextStepAt: new Date(基 + 86_400_000), nextStepText: "周内回价" } as never, ...补 }));
  };
  it("没有联系人（线索上没姓名电话邮箱）：照建，记进程", async () => {
    await 建项目();
    await 记成了进程();
  });
  it("建得出联系人：记沟通并带上他", async () => {
    const 甲 = await 联系人("王一", { isPrimary: true });
    await 建项目();
    expect(await 沟通们()).toMatchObject([{ contactId: 甲 }]);
    expect(await 进程们()).toHaveLength(0);
  });
});

describe("挂已有客户转项目", () => {
  const 并 = async (首联: Record<string, unknown> = {}) => {
    const lead = (await raw.lead.findFirst()) ?? (await raw.lead.create({ data: { name: "QA-甲公司", phone: "13800004199", ownerId: 负责人 } }));
    return 作为(() => mergeLeadInto(lead.id, 客户, { ...跟进稿(), ...首联 } as never));
  };
  const 两位 = async () => {
    await 联系人("王一", { phone: "13800004199" });
    return 联系人("李二");
  };
  it("几位都不是主要的：回清单什么都不写；点一位就记沟通", async () => {
    const 乙 = await 两位();
    const r = await 并();
    expect(r).toMatchObject({ ok: false, 缺联系人: { 联系人们: expect.any(Array) } });
    expect(await raw.project.count()).toBe(0);
    expect(await 并({ 联系人Id: 乙 })).toMatchObject({ ok: true });
    expect(await 沟通们()).toMatchObject([{ contactId: 乙 }]);
  });
  it("点「记为项目进程」：照转，记进程", async () => {
    await 两位();
    expect(await 并({ 记进程: true })).toMatchObject({ ok: true, 提示: 记成进程提示 });
    await 记成了进程();
  });
});

describe("读联系人闸", () => {
  it("看不到这位客户的读不到联系人", async () => {
    await 联系人("王一");
    await 联系人("李二");
    expect(JSON.stringify(await 作为(() => 读联系人闸(客户, "PHONE")))).toContain("王一");
    const r = JSON.stringify(await 作为(() => 读联系人闸(客户, "PHONE"), 别人));
    expect(r).not.toContain("王一");
    expect(r).not.toContain("李二");
  });
  it("只负责其中一个项目、看不到客户：首页卡说的和保存时一样；设了主联系人就写明会带上他", async () => {
    await 联系人("王一");
    const 主 = await 联系人("李二");
    const p = await raw.project.create({ data: { name: "别人负责的项目", customerId: 客户, ownerId: 别人, creatorId: 别人, node: "潜客培育", phase: "线索" } });
    忘掉企业版范围();
    const 读 = () => 作为(() => 读联系人闸(客户, "PHONE", undefined, p.id), 别人);
    const r = await 读();
    expect(r).toMatchObject({ ok: false, error: "你选不了这位客户的联系人：可以记成项目进程；要记成沟通，请系统管理员在项目上设一位主联系人", 缺联系人: { 看不到: true, 联系人们: [], 项目们: [{ id: p.id }] } });
    expect(JSON.stringify(r)).not.toContain("王一");
    await raw.project.update({ where: { id: p.id }, data: { contactId: 主 } });
    expect(await 读()).toMatchObject({ ok: true, contactId: 主, 联系人名: "李二" });
    // 按项目问（X³ 项目卡）也说得出会带上谁；自己硬传别的联系人，拿不到名字
    expect(await 作为(() => 读联系人闸(客户, "PHONE", undefined, p.id, true), 别人)).toMatchObject({ ok: true, contactId: 主, 联系人名: "李二" });
    const 别的 = (await raw.contact.findFirst({ where: { name: "王一", customerId: 客户 } }))!.id;
    expect(JSON.stringify(await 作为(() => 读联系人闸(客户, "PHONE", 别的, p.id, true), 别人))).not.toContain("王一");
  });
  it("只负责项目、看不到客户：项目页记沟通那格默认带上主联系人（只给名字）；改项目时交回来的空不清掉他", async () => {
    const 主 = await 联系人("李二", { position: "采购" });
    const p = await raw.project.create({ data: { name: "别人负责的项目", customerId: 客户, ownerId: 别人, creatorId: 别人, node: "潜客培育", phase: "线索", contactId: 主 } });
    忘掉企业版范围();
    const 载 = await 作为(() => 读项目详情(登录.user as never, p.id), 别人);
    expect(载.种).toBe("有");
    if (载.种 !== "有") return;
    expect(载.客户入口).not.toBe("详情");
    expect(载.props.p.记沟通联系人).toEqual({ id: 主, name: "李二", position: null });
    // 编辑框：有设但看不到，只给一个是非标记
    expect(载.props.p.contact).toBeFalsy();
    expect(载.props.p.主联系人看不到).toBe(true);
    await raw.project.update({ where: { id: p.id }, data: { contactId: null } });
    忘掉企业版范围();
    const 没设 = await 作为(() => 读项目详情(登录.user as never, p.id), 别人);
    expect(没设.种 === "有" && 没设.props.p.主联系人看不到).toBeFalsy();
    await raw.project.update({ where: { id: p.id }, data: { contactId: 主 } });
    忘掉企业版范围();
    expect(await 作为(() => 改项目(登录.user as never, p.id, { remark: "补一句", contactId: null }), 别人)).toMatchObject({ ok: true });
    expect(await raw.project.findUnique({ where: { id: p.id } })).toMatchObject({ remark: "补一句", contactId: 主 });
  });
  it("项目在公海、或只是项目负责人的上级：不能顺着项目拿到同事客户的联系人名字", async () => {
    const 主 = await 联系人("李二");
    const 上级 = "cb_boss";
    const p = await raw.project.create({ data: { name: "公海里的项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, node: "潜客培育", phase: "线索", contactId: 主, pooledAt: new Date(基) } });
    const 问 = (谁: string) => 作为(() => 读联系人闸("", "PHONE", undefined, p.id, true), 谁);
    忘掉企业版范围();
    expect(await 问(别人)).toBeNull();
    // 下属负责项目、客户是别人的：上级看得到项目，拿不到联系人
    await raw.project.update({ where: { id: p.id }, data: { pooledAt: null, ownerId: 别人 } });
    await raw.user.create({ data: { id: 上级, name: 上级, email: `${上级}@x.com`, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 上级, bizRole: "sales_mgr" } });
    const 员 = await raw.entMember.findUnique({ where: { userId: 别人 } });
    await raw.entMember.upsert({ where: { userId: 别人 }, create: { userId: 别人, bizRole: "sales", managerId: 上级 }, update: { managerId: 上级 } });
    try {
      忘掉企业版范围();
      expect(await 作为(() => prisma.project.findUnique({ where: { id: p.id }, select: { id: true } }), 上级)).toEqual({ id: p.id });
      expect(await 问(上级)).toBeNull();
      expect(await 问(别人)).toMatchObject({ ok: true, 联系人名: "李二" });
    } finally {
      if (员) await raw.entMember.update({ where: { userId: 别人 }, data: { managerId: 员.managerId } }); else await raw.entMember.delete({ where: { userId: 别人 } });
      await raw.entMember.delete({ where: { userId: 上级 } }); await raw.user.delete({ where: { id: 上级 } }); 忘掉企业版范围();
    }
  });
  it("看得到客户的负责人：主动清掉主联系人照样清得掉", async () => {
    const 主 = await 联系人("李二");
    const p = await raw.project.create({ data: { name: "自己的项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, node: "潜客培育", phase: "线索", contactId: 主 } });
    忘掉企业版范围();
    expect(await 作为(() => 改项目(登录.user as never, p.id, { contactId: null }))).toMatchObject({ ok: true });
    expect((await raw.project.findUnique({ where: { id: p.id } }))!.contactId).toBeNull();
  });
});

describe("查重领取挂到原有项目（T-0727：闸不挡主动作）", () => {
  const 领记 = async (联系人名们: string[]) => {
    const ids: string[] = [];
    for (const n of 联系人名们) ids.push(await 联系人(n));
    const p = await raw.project.create({ data: { name: "原有项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, node: "潜客培育", phase: "线索" } });
    const 好 = { type: "PHONE", method: null, initiator: null, content: 话(), occurredAt: new Date(基 - 60_000) };
    const 回 = await 作为(() => prisma.$transaction((tx) => 查重领取记沟通(tx, 负责人, p.id, 好 as never, new Date(基), false)));
    return { ids, p, 回, 好 };
  };
  it("项目没有主联系人、客户几位：不拦、记成项目进程，不记沟通、不动最近跟进时间", async () => {
    const { p, 回, 好 } = await 领记(["甲", "乙"]);
    expect(回).toBe("");
    expect(await 沟通们()).toEqual([]);
    expect(await 进程们()).toMatchObject([{ projectId: p.id, content: 好.content, ownerId: 负责人 }]);
    expect(await 最近跟进()).toBeNull();
  });
  it("客户只有一位联系人：默认带上他，照记沟通", async () => {
    const { ids, 回 } = await 领记(["甲"]);
    expect(await 沟通们()).toMatchObject([{ id: 回, contactId: ids[0] }]);
    expect(await 进程们()).toEqual([]);
  });
});
