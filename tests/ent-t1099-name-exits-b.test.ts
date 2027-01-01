/**
 * T-1099 收尾六：客户页几处客户端直接调的动作，返回值和喂给 AI 的提示词里名字按看的人打码（整页套壳管不到）。
 * 落库的（使用痕迹）照存原名。数据全是虚构的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1099x-"));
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

import { 北京日期 } from "./helpers/beijing-date";
const 模型 = vi.hoisted(() => ({ 提示词: [] as string[] }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), chatJSON: async (p: string) => { 模型.提示词.push(p); return { followUp: { type: "PHONE", content: "聊" }, story: "聊过", current: "在谈", talkingPoints: [], risks: [] }; } }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: () => true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: () => true }));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 联系人号码先查, saveContact } from "@/app/(app)/customers/[id]/actions";
import { 沟通可选项目 } from "@/actions/follow-pick-actions";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import { parseFollowUpDraft } from "@/actions/follow-draft-actions";
import { 关联客户 } from "@/app/(app)/customers/[id]/link-actions";
import { 搜项目联系人 } from "@/app/(app)/projects/relate-actions";

const 甲 = "nx_a";
const 以甲 = <T,>(f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 甲, name: "甲", role: "SALES" }; return 以谁的身份(甲, f); };
const 号 = { 客: "13812345678", 联: "13712345678", 介: "13612345678", 项: "13512345678" };
const 原文 = (x: unknown) => { const s = typeof x === "string" ? x : JSON.stringify(x); return Object.values(号).filter((n) => s.includes(n)); };
let 甲客: string, 别客: string, 甲项: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCustomerLink", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 甲, email: `${甲}@x.com`, name: "甲", password: "x", role: "SALES" } });
  await raw.entMember.create({ data: { userId: 甲, bizRole: "sales", line: "内贸" } });
  const 介 = (await raw.customer.create({ data: { name: `探介${号.介}`, phone: "", salesOwnerId: 甲 } })).id;
  甲客 = (await raw.customer.create({ data: { name: `探客甲${号.客}`, phone: "", salesOwnerId: 甲, referrerCustomerId: 介 } })).id;
  别客 = (await raw.customer.create({ data: { name: "探客丙", phone: "", salesOwnerId: 甲 } })).id;
  甲项 = (await raw.project.create({ data: { name: `探项甲 ${号.项}`, customerId: 甲客, ownerId: 甲, creatorId: 甲, phase: "线索", node: "线索验证", nextStepAt: new Date(`${北京日期()}T04:00:00Z`), nextStepText: "回访" } })).id;
  await raw.contact.create({ data: { name: `探联 ${号.联}`, phone: "13900000001", customerId: 甲客, isPrimary: true } });
  await raw.followUp.create({ data: { customerId: 甲客, ownerId: 甲, type: "OTHER", title: "聊", content: "编造的纪要", occurredAt: new Date(`${北京日期()}T04:00:00Z`) } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { sales: "藏" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 撞号 = [{ kind: "phone", value: "13900000001", numberKey: "13900000001" }];

describe("电话对本人是「藏」时，动作返回值里的名字打码", () => {
  it("联系人号码先查：撞到的联系人名、客户名打码，撞的号原样回", async () => {
    const r = await 以甲(() => 联系人号码先查(撞号, null, 别客));
    expect(r.ok && r.撞了.length).toBe(1);
    expect(原文(r)).toEqual([]);
    expect(JSON.stringify(r)).toContain("138****5678");
    expect(r.ok && r.撞了[0].value).toBe("13900000001");
  });
  it("保存联系人撞号：错误句和清单打码", async () => {
    const r = await 以甲(() => saveContact({ customerId: 别客, name: "新人", phone: "13900000001", isPrimary: false } as never));
    expect(JSON.stringify(r)).toContain("137****5678");
    expect(原文(r)).toEqual([]);
  });
  it("沟通可选项目：项目名打码", async () => {
    const r = await 以甲(() => 沟通可选项目(甲客));
    expect(JSON.stringify(r)).toContain("135****5678");
    expect(原文(r)).toEqual([]);
  });
  it("关联客户「已经关联过了」：对方客户名打码", async () => {
    expect(await 以甲(() => 关联客户(别客, 甲客))).toEqual({ ok: true });
    const r = await 以甲(() => 关联客户(别客, 甲客));
    expect(JSON.stringify(r)).toContain("138****5678");
    expect(原文(r)).toEqual([]);
  });
  it("搜项目联系人：名、附注打码", async () => {
    const r = await 以甲(() => 搜项目联系人(甲项, ""));
    expect(JSON.stringify(r)).toContain("137****5678");
    expect(原文(r)).toEqual([]);
  });
  it("简报：提示词里客户、联系人、介绍人名打码，项目名照旧整号抹掉；使用痕迹落库照存原名", async () => {
    模型.提示词.length = 0;
    const r = await 以甲(() => generateBrief({ customerId: 甲客 }));
    expect(r).toMatchObject({ ok: true });
    expect(模型.提示词[0]).toContain("138****5678");
    expect(模型.提示词[0]).toContain("136****5678");
    expect(模型.提示词[0]).toContain("探项甲 [号码]"); // 项目下一步段原本就整号抹掉
    expect(原文(模型.提示词[0])).toEqual([]);
    expect(JSON.stringify(await raw.auditLog.findMany())).toContain(`探客甲${号.客}`);
  });
  it("速记：提示词里客户、联系人名打码", async () => {
    模型.提示词.length = 0;
    const r = await 以甲(() => parseFollowUpDraft({ customerId: 甲客, text: "今天聊了一下进度" }));
    expect(r).toMatchObject({ ok: true });
    expect(模型.提示词[0]).toContain("137****5678");
    expect(原文(模型.提示词[0])).toEqual([]);
  });
});
