/**
 * T-1798：首页记沟通卡确认后撤销，库里每张表各留什么。整库逐表快照比对：
 * 沟通是软删（进回收站），挂项目那一行跟着留，操作记录只增不删，写成记号删掉。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1798-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ 有: true, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => (登录.有 ? 登录.user : null), requireUser: async () => { if (!登录.有) throw new Error("REDIRECT:/login"); return 登录.user; } }));
// 真的写拦认 cookie；这里没有请求，照登录人身上的 视图由 判（真票那条路在 ent-view-as.test.ts）
vi.mock("@/lib/view-as-core", async (原) => {
  const m = await 原<typeof import("@/lib/view-as-core")>();
  return { ...m, 视图写拦: async () => { if ((登录.user as { 视图由?: unknown }).视图由) throw new m.视图只读错误(); } };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { applyProposal, undoProposal } from "@/actions/ai-apply";
import { 改项目沟通 } from "@/actions/project-actions";
import type { Proposal } from "@/lib/agent/proposals";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 卡片撤销过时话 } from "@/lib/enterprise/follow-perm";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 我 = "t1798_me", 旁人 = "t1798_x";
const 以 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: "SALES" };
  return 以谁的身份(id, f);
};
let 客 = "", 项 = "", 联 = "", 序 = 0;
const 原目录 = process.env.CRM_DATA_DIR;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = path.join(临时.dir, "data");
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [我, 旁人]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: id, bizRole: "sales", line: "内贸" } });
  }
  客 = (await raw.customer.create({ data: { name: "探-我的客户", bizLine: "内贸", phone: "13000000101", salesOwnerId: 我, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  联 = (await raw.contact.findFirstOrThrow({ where: { customerId: 客 } })).id;
  项 = (await raw.project.create({ data: { name: "探-我的项目", customerId: 客, ownerId: 我, creatorId: 我, phase: "商机", node: 字典of(true).节点们.商机[0], bizLine: "内贸", contactId: 联 } })).id;
  await setSetting("enterprise.pool_by_line.on", true);
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 登录.有 = true; vi.setSystemTime(此刻); 忘掉企业版范围(); });
afterAll(async () => {
  vi.useRealTimers(); await raw.$disconnect();
  if (原目录 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原目录;
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

type 照 = Record<string, Map<string, Record<string, unknown>>>;
async function 拍(): Promise<照> {
  const 全 = await raw.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type='table'");
  const 表 = 全.filter((t) => !t.name.startsWith("sqlite_") && !t.name.startsWith("_"));
  const o: 照 = {};
  for (const { name } of 表) {
    // 逐列转成文本读：有的列超出 INT，直接 SELECT * 读不出来
    const 列 = await raw.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM pragma_table_info('${name}')`);
    const 行 = await raw.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${列.map((c) => `quote("${c.name}") AS "${c.name}"`).join(", ")} FROM "${name}"`);
    o[name] = new Map(行.map((r) => [String(r.id ?? JSON.stringify(r)), r]));
  }
  return o;
}
const 串 = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x));
function 比(前: 照, 后: 照) {
  const 增: Record<string, number> = {}, 删: Record<string, number> = {}, 改: Record<string, string[]> = {};
  for (const t of Object.keys(后)) {
    for (const [k, r] of 后[t]) {
      const 旧 = 前[t].get(k);
      if (!旧) 增[t] = (增[t] ?? 0) + 1;
      else { const 列 = Object.keys(r).filter((c) => 串(r[c]) !== 串(旧[c])); if (列.length) 改[t] = [...new Set([...(改[t] ?? []), ...列])].sort(); }
    }
    for (const k of 前[t].keys()) if (!后[t].has(k)) 删[t] = (删[t] ?? 0) + 1;
  }
  return { 增, 删, 改 };
}

const 确认 = async () => {
  const r = await 以(我, () => applyProposal({
    id: `f${++序}`, kind: "add_followup", customerId: 客, customerName: "随便", projectId: 项, contactId: 联, reason: "测试",
    type: "PHONE", title: "", content: `电话里确认了样品数量和交期，约了下次看样 ${序}`, occurredAt: new Date(此刻.getTime() - 60_000).toISOString(),
  } as unknown as Proposal));
  expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
  return (r as { 撤销: { kind: "add_followup"; customerId: string; id: string } }).撤销;
};
const 还在 = () => raw.followUp.count({ where: { customerId: 客, deletedAt: null } });

describe("记沟通卡确认后撤销（T-1798）", () => {
  it("走库：没删的沟通回到原数，各表增删改固定", async () => {
    const 原数 = await 还在(), 前 = await 拍();
    const u = await 确认();
    const 中 = await 拍();
    expect(await 以(我, () => undoProposal(u))).toEqual({ ok: true });
    const 后 = await 拍();
    expect(await 还在()).toBe(原数);
    expect((await raw.followUp.findUnique({ where: { id: u.id } }))?.deletedAt).toBeTruthy();
    const 净 = 比(前, 后);
    expect(比(前, 中).增).toEqual({ FollowUp: 1, FollowUpProject: 1, EntFollowUpMeta: 1, EntFollowUpMark: 1, AuditLog: 2 });
    // 撤销不硬删任何行：沟通进回收站，挂项目、编号、标记跟着留着好恢复；操作记录多两条（删除、撤销）
    expect(净.删).toEqual({});
    expect(净.增).toEqual({ FollowUp: 1, FollowUpProject: 1, EntFollowUpMeta: 1, EntFollowUpMark: 1, AuditLog: 4 });
    expect(净.改).toEqual({ Customer: ["updatedAt"] });
  });

  it("超过 10 分钟、不是本人：各回什么话，沟通留着", async () => {
    const u = await 确认();
    const 原数 = await 还在();
    const 别人 = await 以(旁人, () => undoProposal(u));
    // createdAt 由 Prisma 引擎按真实时间填，不受假时钟管：从这条自己的建立时刻往后推
    const { createdAt } = await raw.followUp.findUniqueOrThrow({ where: { id: u.id } });
    vi.setSystemTime(new Date(createdAt.getTime() + 11 * 60_000));
    const 超时 = await 以(我, () => undoProposal(u));
    expect(别人).toMatchObject({ ok: false });
    expect(超时).toEqual({ ok: false, error: 卡片撤销过时话 });
    expect(await 还在()).toBe(原数);
  });

  it("沟通确认后被本人改过：10 分钟内照样撤掉", async () => {
    const u = await 确认();
    const 原数 = await 还在();
    const 改 = await 以(我, () => 改项目沟通(项, u.id, { type: "PHONE", content: "改过的内容，约了下周再看样", occurredAt: 此刻.toISOString(), contactId: 联 }));
    const r = await 以(我, () => undoProposal(u));
    expect(改).toMatchObject({ ok: true });
    expect(r).toEqual({ ok: true });
    expect(await 还在()).toBe(原数 - 1);
  });
});
