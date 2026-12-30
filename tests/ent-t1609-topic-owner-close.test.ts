/**
 * T-1609：点评发起人看不到这个项目了（换了带教教练、停用），项目负责人能关、能回，回复时带提示。
 * 造数照 ent-coach-topic.test.ts；数据编造，时间固定注入。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-t1609-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
// 飞书推送不出网
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读项目主题 } from "@/packs/coach/lib/coach-topic-db";
import { 发主题动作, 回复主题动作, 关闭主题动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";
import { 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache } from "@/lib/settings";

const 人 = {
  老板: "ct_boss", // director：系统管理员
  线总: "ct_line", // director + 外贸：条线总管理
  内线总: "ct_nline", // director + 内贸：别线的条线总管理
  大组长: "ct_big", // sales_mgr，组长的上级（隔一级）
  组长: "ct_mgr", // sales_mgr，销售甲的直属上级
  虚管: "ct_dot", // sales_mgr，销售甲的虚线上级
  甲: "ct_a", // sales，外贸，项目负责人
  乙: "ct_b", // sales，内贸，同级
  市场: "ct_mkt", // marketing_mgr，乙的直属上级（11-17 评估：按关系认，对乙的项目能发）
  市场2: "ct_mkt2", // marketing_mgr，跟谁都没有上下级关系：不能发
  管理员: "ct_adm", // admin：只读，看得到主题、不发
  教练: "ct_coach", // coach，账号 ADMIN
  内教练: "ct_ncoach", // coach + 内贸：第一版不按线，照样看全部、能发
  组员: "ct_ops", // project_ops，进了甲的项目组
  没角色: "ct_none", // 账号 ADMIN，没业务角色
} as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], role: r === "教练" || r === "没角色" ? "ADMIN" : "SALES" });
const 叫 = (r: 谁) => ({ ...登录.user, id: 人[r], name: r, role: 我(r).role });
const 当 = (r: 谁) => { 登录.user = 叫(r); };

let 客户: string;
let 项目: string;
let 乙项目: string;
let 公海项目: string;

async function 建() {
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntCustomerClock", "EntProjectCold", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 我(名 as 谁).role, active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.内线总, bizRole: "director", line: "内贸" },
      { userId: 人.大组长, bizRole: "sales_mgr" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.市场 },
      { userId: 人.市场, bizRole: "marketing_mgr" },
      { userId: 人.市场2, bizRole: "marketing_mgr" },
      { userId: 人.管理员, bizRole: "admin" },
      { userId: 人.教练, bizRole: "coach" },
      { userId: 人.内教练, bizRole: "coach", line: "内贸" },
      { userId: 人.组员, bizRole: "project_ops" },
    ],
  });
  const 时 = new Date();
  // 企业版客户没有电话（E-260）：号记在主要联系人上（放回公海查联系方式按联系人的号判）
  客户 = (await raw.customer.create({ data: { name: "编造公司", phone: "", salesOwnerId: 人.甲, bizLine: "外贸", lastFollowAt: 时, contacts: { create: { name: "编造联系人", phone: "13800001111", isPrimary: true } } } })).id;
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证", nextStepAt: 时, nextStepText: "周三再打" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  const 乙客户 = (await raw.customer.create({ data: { name: "编造公司乙", phone: "", salesOwnerId: 人.乙, bizLine: "内贸", contacts: { create: { name: "编造联系人乙", phone: "13800002222", isPrimary: true } } } })).id;
  乙项目 = (await raw.project.create({ data: { name: "乙的项目", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证" } })).id;
  公海项目 = (await raw.project.create({ data: { name: "公海项目", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证", pooledAt: new Date() } })).id;
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
}, 60_000);
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(北京时刻("2001-02-03 10:00")); await 建(); });
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 项目行 = (id: string) => raw.project.findUniqueOrThrow({ where: { id }, include: { members: true } }).then((p) => ({ ...p, 已加入: p.members.filter((m) => m.inviteStatus === "JOINED").map((m) => m.userId) }));
// 甲换了带教：组长不再是甲的上级，看不到甲的项目（业务角色还在）
const 换走 = async () => { await raw.entMember.update({ where: { userId: 人.甲 }, data: { managerId: null } }); 忘掉企业版范围(); };
const 甲看能关 = async () => (await 读项目主题(我("甲"), 项目))?.们[0]?.能关;
const 发 = async (r: 谁, projectId = 项目, x: Record<string, unknown> = {}) => { 当(r); return 发主题动作(projectId, { title: `${r}的主题`, body: "建议先问清预算", ...x }); };
const 一条 = () => raw.entCoachTopic.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

describe("T-1609 发起人看不到项目时负责人能关", () => {
  it("发起人看得到项目：负责人不能关，回复不带提示", async () => {
    expect(await 发("组长")).toMatchObject({ ok: true });
    const t = await 一条();
    expect(await 甲看能关()).toBe(false);
    当("甲");
    expect(await 回复主题动作(t.id, "收到")).toEqual({ ok: true });
    expect(await 关闭主题动作(t.id)).toEqual({ ok: false, error: "只有发起人或系统管理员能关闭（发起人停用、或已看不到这个项目时，负责人也能关）" });
  });
  it("发起人换走后看不到：负责人能回（带提示）、能关", async () => {
    expect(await 发("组长")).toMatchObject({ ok: true });
    const t = await 一条();
    await 换走();
    expect(await 甲看能关()).toBe(true);
    当("甲");
    expect(await 回复主题动作(t.id, "收到")).toEqual({ ok: true, 提示: "发起点评的 组长 已看不到这个项目，收不到这条回复；谈完可以直接关闭" });
    expect(await raw.entCoachReply.count({ where: { topicId: t.id } })).toBe(1);
    expect(await 关闭主题动作(t.id)).toEqual({ ok: true });
    expect(await 一条()).toMatchObject({ status: "已关闭", closedById: 人.甲 });
  });
  it("发起人停用：负责人照旧能关", async () => {
    expect(await 发("教练")).toMatchObject({ ok: true });
    const t = await 一条();
    await raw.user.update({ where: { id: 人.教练 }, data: { active: false } });
    忘掉企业版范围();
    expect(await 甲看能关()).toBe(true);
    当("甲");
    expect(await 关闭主题动作(t.id)).toEqual({ ok: true });
  });
  it("项目在公海、点评已关：都不能关", async () => {
    expect(await 发("组长")).toMatchObject({ ok: true });
    const t = await 一条();
    await 换走();
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date() } });
    当("甲");
    expect((await 关闭主题动作(t.id)).ok).toBe(false);
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: null } });
    await raw.entCoachTopic.update({ where: { id: t.id }, data: { status: "已关闭" } });
    expect(await 甲看能关()).toBe(false);
    expect((await 关闭主题动作(t.id)).ok).toBe(false);
  });
});
