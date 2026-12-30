/**
 * T-1099 收尾三乙：每个会写名字的入口各走一遍，提交页面上看到的打码名——认得出原号存原名，认不出整笔拒并说清；
 * 库里任何名字列不出现打码样子。再加只读出口（导出、复盘四页签、跟进计划、选客户框）按三种人各看一遍。数据全是虚构的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1099e-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 名字号打码 } from "@/lib/name-phone";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { patchCustomer, saveCustomer, assignSalesOwner } from "@/app/(app)/customers/actions";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 合并客户 } from "@/app/(app)/customers/merge-actions";
import { convertLead, mergeLeadInto } from "@/app/(app)/leads/actions";
import { 预览导入, 执行导入 } from "@/app/(app)/customers/import-actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 挑客户写入飞书入站 } from "@/packs/feishu/ui/feishu-inbox/actions";
import { 猜列, 字段表 } from "@/lib/import/fields";
import { 导出客户, 开始完整导出, 读取完整导出批次 } from "@/app/(app)/customers/export-action";
import OverviewPage from "@/app/(app)/overview/page";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 搜客户, 取客户选项 } from "@/app/(app)/customers/[id]/pick";
import { getBusiness } from "@/lib/business";
import { 北京日期 } from "./helpers/beijing-date";

vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: () => true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: () => true }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));

const 人 = { 老板: "ne_boss", 教练: "ne_coach", 甲: "ne_a", 乙: "ne_b" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; return 以谁的身份(人[r], f); };
const 原号 = "13812345678";
const 原名 = `探客甲${原号}`;
const 看到 = "探客甲138****5678";
const 认不出 = "陌生135****9999";
const 话 = /打了码/;
let 甲客: string, 甲客2: string, 甲项: string, 联: string;

/** 库里哪些名字列是打码样子（种子里没有本来就带星的） */
const 星名 = async () => {
  const 出: string[] = [];
  for (const t of ["customer", "project", "contact", "unassignedContact", "channel", "lead", "opportunity"] as const) {
    const 行 = await (raw[t] as unknown as { findMany: () => Promise<Record<string, unknown>[]> }).findMany();
    for (const r of 行) for (const k of ["name", "shortName", ...(t === "lead" ? ["contact"] : [])]) if (String(r[k] ?? "").includes("****") && !(t === "lead" && String(r.id).startsWith("seed"))) 出.push(`${t}.${k}=${String(r[k])}`);
  }
  return 出;
};
const 回话 = async (f: () => Promise<unknown>) => { try { return JSON.stringify(await f()); } catch (e) { return `抛:${(e as Error).message}`; } };
/** 认不出：回话说清原因（不是抛错），库里没有星 */
const 拒了 = async (f: () => Promise<unknown>) => {
  const r = await 回话(f);
  expect(r).toMatch(话);
  expect(r).not.toContain("抛:");
  expect(await 星名()).toEqual([]);
};
const 成了 = async (f: () => Promise<unknown>) => {
  const r = await 回话(f);
  expect(r).toContain('"ok":true');
  expect(await 星名()).toEqual([]);
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["InboundCommunicationIngest", "ImportRow", "ImportBatch", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.教练, bizRole: "coach" },
    { userId: 人.甲, bizRole: "sales", line: "内贸" },
    { userId: 人.乙, bizRole: "sales", line: "内贸" },
  ] });
  甲客 = (await raw.customer.create({ data: { name: 原名, phone: "", salesOwnerId: 人.甲 } })).id;
  甲客2 = (await raw.customer.create({ data: { name: "探客丙", phone: "", salesOwnerId: 人.甲 } })).id;
  甲项 = (await raw.project.create({ data: { name: `探项甲 ${原号}`, customerId: 甲客, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } })).id;
  联 = (await raw.contact.create({ data: { name: `探联 ${原号}`, customerId: 甲客, isPrimary: true } })).id;
  await raw.channel.create({ data: { name: "展会", channelOwnerId: 人.甲 } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("只读出口：三种人各看到什么", () => {
  /** 页面里嵌的服务端组件（async 函数）也跑出来 */
  const 展开 = async (x: unknown): Promise<unknown> => {
    if (Array.isArray(x)) return Promise.all(x.map(展开));
    if (!x || typeof x !== "object") return x;
    const e = x as { $$typeof?: symbol; type?: unknown; props?: unknown };
    if (e.$$typeof && typeof e.type === "function" && e.type.constructor.name === "AsyncFunction") return 展开(await (e.type as (p: unknown) => Promise<unknown>)(e.props));
    if (e.$$typeof) return 展开(e.props);
    if (Object.getPrototypeOf(x) !== Object.prototype) return x instanceof Map ? 展开([...x]) : x;
    return Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => [k, k === "_owner" || k === "_store" ? null : await 展开(v)])));
  };
  const 全 = async (r: 谁, f: () => Promise<unknown>) => 回话(() => 以(r, async () => 展开(await f())));
  const 页 = (tab: string) => () => OverviewPage({ searchParams: Promise.resolve({ tab }) } as never);
  const 出口: [string, () => Promise<unknown>][] = [
    ["导出客户", () => 导出客户({} as never)],
    ["完整导出", async () => { const s = await 开始完整导出({} as never); return s.拒绝 ? s : 读取完整导出批次({} as never, s.截止, "客户"); }],
    ["复盘任务页签", 页("todo")], ["复盘卡点页签", 页("block")], ["复盘沟通页签", 页("talk")], ["复盘数据页签", 页("data")],
    ["跟进计划", () => 取计划页属性({ ...登录.user } as never, {} as never)],
    ["选客户框搜索", () => 搜客户("探客")],
    ["选客户框选项", () => 取客户选项(甲客)],
  ];
  beforeAll(async () => {
    const 天 = new Date(`${北京日期()}T04:00:00Z`);
    await raw.followPlan.create({ data: { subject: `回访${原号}`, plannedAt: 天, customerId: 甲客, ownerId: 人.甲 } });
    await raw.followPlan.create({ data: { subject: `办完计划${原号}`, plannedAt: 天, customerId: 甲客, ownerId: 人.甲, done: true, doneAt: 天 } });
    await raw.task.create({ data: { title: `待办${原号}`, dueAt: 天, customerId: 甲客, ownerId: 人.甲 } });
    await raw.task.create({ data: { title: `办完待办${原号}`, dueAt: 天, customerId: 甲客, ownerId: 人.甲, done: true, doneAt: 天 } });
    await raw.followUp.create({ data: { customerId: 甲客, ownerId: 人.甲, type: "OTHER", title: "聊", content: "编造的纪要", occurredAt: 天 } });
    await raw.entBlocker.create({ data: { code: "BLK-t1099", title: "卡一下", projectId: 甲项, customerId: 甲客, description: "编造", phase: "线索", type: "其他", impact: "一般", obstacle: "编造", dueDays: 3, dueAt: 天, creatorId: 人.甲 } as never });
  });
  it("导出（能导的是总管理；他的电话设藏时）", async () => {
    expect(await 全("老板", () => 导出客户({} as never))).toContain(原号); // 没藏时看得到
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { director: "藏" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    for (const f of [出口[0][1], 出口[1][1]]) {
      const 读 = await 全("老板", f);
      expect(读).toContain("138****5678");
      expect(读).not.toContain(原号);
    }
    await setSetting(规则.字段权限.key, false);
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  it("跟进计划：没办的、已完成的计划和待办标题，教练看打码、负责人看原样", async () => {
    const f = () => 取计划页属性({ ...登录.user } as never, { scope: "all" } as never);
    const 教 = await 全("教练", f), 负 = await 全("甲", f);
    for (const 头 of ["回访", "办完计划", "办完待办"]) { expect(教).toContain(`${头}138****5678`); expect(负).toContain(`${头}${原号}`); }
    expect(教).not.toContain(原号);
  });
  it.each(出口)("%s", async (名, f) => {
    const 负 = await 全("甲", f), 同 = await 全("乙", f), 教 = await 全("教练", f);
    console.log(`出口 ${名} 负责人含原号=${负.includes(原号)} 抛=${[负, 同, 教].filter((s) => s.startsWith("抛:")).map((s) => s.slice(0, 120)).join("|")} 教练见打码=${教.includes("138****5678")}`);
    expect(同).not.toContain(原号);
    expect(教).not.toContain(原号);
  });
});

describe("写入口：看不到完整号的角色交回页面上看到的打码名", () => {
  beforeAll(async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏", director: "藏" } });
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  it("甲、老板确实看的是打码名", async () => {
    for (const r of ["甲", "老板"] as const) expect(await 以(r, async () => (await 名字打码器(人[r])).名(原名, 甲客))).toBe(看到);
  });
  it("新建客户", async () => { await 拒了(() => 以("甲", () => saveCustomer({ name: 认不出, salesOwnerId: 人.甲 } as never))); });
  it("编辑客户（表单）：换回 / 拒", async () => {
    const c = (await raw.customer.findUnique({ where: { id: 甲客 } }))!;
    const 改 = async (name: string) => {
      const updatedAt = (await raw.customer.findUnique({ where: { id: 甲客 } }))!.updatedAt.toISOString();
      const 格 = { salesOwnerId: 人.甲, followStatus: c.followStatus, decisionStatus: c.decisionStatus };
      return 以("甲", () => saveCustomer({ id: 甲客, name, ...格, updatedAt, base: { name: c.name, phone: "", ...格 } } as never));
    };
    await 成了(() => 改(`${看到}（北京）`));
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe(`${原名}（北京）`);
    await 拒了(() => 改(认不出));
    await raw.customer.update({ where: { id: 甲客 }, data: { name: 原名 } });
  });
  it("编辑客户（单格）：换回 / 拒", async () => {
    await 成了(() => 以("甲", () => patchCustomer(甲客, "name", 看到)));
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe(原名);
    await 拒了(() => 以("甲", () => patchCustomer(甲客, "name", 认不出)));
  });
  it("新建、编辑联系人：换回 / 拒", async () => {
    await 成了(() => 以("甲", () => saveContact({ customerId: 甲客, name: 看到, wechat: "wx_ne_1", isPrimary: false } as never)));
    expect(await raw.contact.count({ where: { name: 原名 } })).toBe(1);
    await 成了(() => 以("甲", () => saveContact({ id: 联, customerId: 甲客, name: "探联 138****5678 改", isPrimary: true } as never)));
    expect((await raw.contact.findUnique({ where: { id: 联 } }))?.name).toBe(`探联 ${原号} 改`);
    await 拒了(() => 以("甲", () => saveContact({ id: 联, customerId: 甲客, name: 认不出, isPrimary: true } as never)));
    await 拒了(() => 以("甲", () => saveContact({ customerId: 甲客, name: 认不出, wechat: "wx_ne_2", isPrimary: false } as never)));
  });
  it("编辑项目名：换回 / 拒", async () => {
    await 成了(() => 以("甲", () => 编辑项目(甲项, { name: "探项甲 138****5678 二期" } as never)));
    expect((await raw.project.findUnique({ where: { id: 甲项 } }))?.name).toBe(`探项甲 ${原号} 二期`);
    await 拒了(() => 以("甲", () => 编辑项目(甲项, { name: 认不出 } as never)));
  });
  it("X³ 确认：改客户名换回 / 拒", async () => {
    const 卡 = (value: string, n: number) => ({ id: `u${n}`, kind: "update_customer", customerId: 甲客, customerName: 看到, reason: "测试", changes: [{ field: "name", value }] }) as never;
    await 成了(() => 以("甲", () => applyProposal(卡(`${看到} X`, 1))));
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe(`${原名} X`);
    await 拒了(() => 以("甲", () => applyProposal(卡(认不出, 2))));
    await raw.customer.update({ where: { id: 甲客 }, data: { name: 原名 } });
  });
  it("X³ 确认：新线索名认不出 → 拒", async () => {
    await 拒了(() => 以("甲", () => applyProposal({ id: "a1", kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: 认不出, contact: "周经理", phone: "13600000001", source: "展会", status: "待跟进", remark: "", 业务线: "内贸", 节点: "潜客培育", 分配方式: 4 } as never)));
  });
  it("X³ 确认：新线索联系人名认不出 → 拒", async () => {
    await 拒了(() => 以("甲", () => applyProposal({ id: "a2", kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: "虚构公司丁", contact: 认不出, phone: "13600000002", source: "展会", status: "待跟进", remark: "", 业务线: "内贸", 节点: "潜客培育", 分配方式: 4 } as never)));
  });
  it("飞书收件挑客户：打码样子的客户照挑照记，名字不动", async () => {
    const 卡 = { id: "f1", kind: "add_followup", customerId: 甲客, customerName: 看到, type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" };
    await raw.user.update({ where: { id: 人.甲 }, data: { feishuOpenId: "ou_ne_a" } as never }).catch(() => {});
    const 行 = await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "ne1", senderExternalId: "ou_ne_a", rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: "聊天", 卡, 候选: [], 原因: "请挑一位", 总结: "总结" }) } });
    await 成了(() => 以("甲", () => 挑客户写入飞书入站(行.id, 甲客, undefined, 联)));
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe(原名);
  });
  it("转线索（项目模式没带首条跟进）、并进客户（号码对不上）：不成功，库里不落星", async () => {
    const l = await raw.lead.create({ data: { id: "seed-lead", name: 认不出, source: "其他", phone: "13600000003" } });
    for (const f of [() => convertLead(l.id), () => mergeLeadInto(l.id, 甲客)]) expect(await 回话(() => 以("老板", f))).toContain('"ok":false');
    expect(await 星名()).toEqual([]);
  });
  const 方案 = async () => {
    const 表头 = ["客户全称", "联系人姓名", "手机号"];
    const 数据 = [[认不出, "周经理", "13600001001"], ["虚构公司戊", 认不出, "13600001002"], ["虚构号13900002222", "虚构号139****2222", "13600001003"], ["虚构公司己", "吴经理", "13600001004"]];
    return { 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness(), true)), 重复行: "跳过" as const };
  };
  it("导入预检：按行写出第几行、哪一列、为什么", async () => {
    const r = await 以("老板", async () => 预览导入(await 方案()));
    if (!r.ok) throw new Error(r.error);
    expect(r.预览.新建).toBe(2);
    expect(r.预览.挡下.map((x) => x.行号)).toEqual([2, 3]);
    expect(r.预览.挡下[0].原因).toMatch(/「客户全称」.*打了码/);
    expect(r.预览.挡下[1].原因).toMatch(/「联系人姓名」.*打了码/);
  });
  it("导入正式写入：认不出的行不进并说明，认得出的存原号", async () => {
    const r = await 以("老板", async () => 执行导入(await 方案(), "t.xlsx"));
    if (!r.ok) throw new Error(r.error);
    expect([r.新建, r.进不了]).toEqual([2, 2]);
    expect(r.没进?.map((x) => x.行号)).toEqual([2, 3]);
    expect(r.没进?.every((x) => 话.test(x.原因))).toBe(true);
    expect(await raw.contact.count({ where: { name: "虚构号13900002222" } })).toBe(1);
    expect(await 星名()).toEqual([]);
  });
  it("合并：不交名字，并完名字列没有星", async () => {
    const r = await 回话(() => 以("老板", () => 合并客户(甲客, 甲客2, { 已核对: true })));
    console.log("合并回话", r.slice(0, 200));
    expect(r).toContain('"ok":true');
    expect(await 星名()).toEqual([]);
  });
  it("转让：不交名字，转完名字原样", async () => {
    await 成了(() => 以("老板", () => assignSalesOwner([甲客], 人.乙, "客户要求换一位同事跟进", undefined, { 说明: "客户要求换一位同事跟进" })));
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe(原名);
  });
});
