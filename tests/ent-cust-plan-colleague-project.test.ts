/**
 * 客户详情页待办计划只留我看得到的（P0-3，P-看-12、P-界面-62、P-转-10）：销售看客户甲，同事 B 在甲名下自己的项目上的计划不给标题 / 负责人 / 链接，只数条数；
 * 没挂项目的（含市场转销售后市场留下的）、挂在我看得到的项目上的、本人的照旧给。销售、销售管理、总管理、系统管理员各走一遍（真库、真组织架构）。
 * 可见项目 id 用 客户页沟通两样 第三样（和沟通记录同一份，不另查库）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-cplan-scope-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 在推项目条件 } from "@/lib/project/active";
import { 客户页沟通两样 } from "@/lib/enterprise/customer-follow-feed";
import { 滤同事项目计划, 数同事在推项目的计划 } from "@/lib/enterprise/plan-owner-view";


const 销售A = "cplan_a";
const 销售B = "cplan_b";
const 销管 = "cplan_mgr";
const 总管 = "cplan_boss";
const 管理员 = "cplan_admin";
const 市场 = "cplan_mkt";
let 甲: string;
let A项目: string;
let B项目: string;
const 基准 = Date.now(); // 计划时间 = 基准 + 偏移，不写死日历日期
const 计划: Record<string, string> = {};

async function 排(subject: string, ownerId: string, projectId: string | null, 天: number) {
  计划[subject] = (await raw.followPlan.create({ data: { customerId: 甲, ownerId, subject, method: "PHONE", plannedAt: new Date(基准 + (365 + 天) * 864e5), projectId } })).id;
}
/** 页面的做法：看得到的项目 id（第三样）+ 滤；取 20 条按计划时间 */
async function 页(me: { id: string; role?: string }, 藏无项目?: { 例外人: ReadonlySet<string> } | null) {
  const [, , 可见] = await 以谁的身份(me.id, () => 客户页沟通两样(me, 甲));
  const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20 });
  const { 留下, 隐藏数 } = 滤同事项目计划(全, 可见, me.id, 藏无项目);
  return { 可见, 标题们: 留下.map((p) => p.subject), 隐藏数 };
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B, 销管, 市场]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  for (const id of [总管, 管理员]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 市场, bizRole: "marketing_mgr" },
    { userId: 总管, bizRole: "director" },
    { userId: 管理员, bizRole: "admin" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-计划客户甲", phone: "13800002701", salesOwnerId: 销售A } })).id;
  A项目 = (await raw.project.create({ data: { name: "QA-A的项目", customerId: 甲, ownerId: 销售A, creatorId: 销售A } })).id;
  B项目 = (await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } })).id;
  await 排("A项目计划", 销售A, A项目, 1);
  await 排("B项目计划", 销售B, B项目, 2);
  await 排("市场留下的客户层计划", 市场, null, 3); // P-转-10：市场转销售后留在市场手里、没挂项目
  await 排("A客户层计划", 销售A, null, 4);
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

describe("客户页待办计划：同事项目上的只数条数（P-看-12、P-界面-62）", () => {
  it("销售：自己项目的、没挂项目的（含市场留下的）照给；同事项目的计划标题不给，只数 1 条", async () => {
    const r = await 页({ id: 销售A });
    expect(r.可见.has(A项目)).toBe(true);
    expect(r.可见.has(B项目)).toBe(false);
    expect(r.标题们).toEqual(["A项目计划", "市场留下的客户层计划", "A客户层计划"]);
    expect(r.标题们).not.toContain("B项目计划");
    expect(r.隐藏数).toBe(1);
  });
  it("销售管理（A、B 的上级）：两个项目都看得到，不隐藏", async () => {
    const r = await 页({ id: 销管 });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toContain("B项目计划");
    expect(r.隐藏数).toBe(0);
  });
  it("总管理：全部看得到，不隐藏", async () => {
    const r = await 页({ id: 总管, role: "ADMIN" });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toHaveLength(4);
    expect(r.隐藏数).toBe(0);
  });
  it("系统管理员：全部看得到，不隐藏", async () => {
    const r = await 页({ id: 管理员, role: "ADMIN" });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toHaveLength(4);
    expect(r.隐藏数).toBe(0);
  });
  it("P-转-10 防回退：市场转销售后，市场留下的没挂项目的计划，销售仍看得到、不进隐藏数", async () => {
    const r = await 页({ id: 销售A });
    expect(r.标题们).toContain("市场留下的客户层计划");
  });
  it("E-925：客户负责人（销售 A）看别人名下不挂项目的计划：同事的藏起来进条数，市场成员留下的照旧淡显，自己的照给", async () => {
    await 排("B客户层计划", 销售B, null, 7);
    const r = await 页({ id: 销售A }, { 例外人: new Set([市场]) });
    expect(r.标题们).toEqual(["A项目计划", "市场留下的客户层计划", "A客户层计划"]);
    expect(r.标题们).not.toContain("B客户层计划");
    expect(r.隐藏数).toBe(2); // B 项目计划 + B 客户层计划
    const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false } });
    const { 隐藏 } = 滤同事项目计划(全, new Set([A项目]), 销售A, { 例外人: new Set([市场]) });
    // 不挂项目的（别人名下）算进条数，挂在项目上的仍只数还在推的（这里 B 项目在推）
    expect(数同事在推项目的计划(隐藏, new Set([B项目]))).toBe(2);
    expect(数同事在推项目的计划(隐藏, new Set<string>())).toBe(1);
  });
  it("E-925：不传 藏无项目（销售管理 / 总管理 / 系统管理员 / 非客户负责人）：不挂项目的别人计划照给", async () => {
    const r = await 页({ id: 销管 });
    expect(r.标题们).toContain("B客户层计划");
    expect(r.隐藏数).toBe(0);
  });
  it("本人的计划永远留下：B 的计划挂在 B 项目上，B 自己看得到；A 的不受影响", async () => {
    const { 留下, 隐藏数 } = 滤同事项目计划([{ ownerId: 销售B, projectId: B项目 }], new Set<string>(), 销售B);
    expect(留下).toHaveLength(1);
    expect(隐藏数).toBe(0);
  });
  it("隐藏数只数还在推的同事项目：已结束 / 在公海里的同事项目上的计划不数", async () => {
    const 结束 = (await raw.project.create({ data: { name: "QA-B已结束项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, result: "流失" } })).id;
    const 公海 = (await raw.project.create({ data: { name: "QA-B公海项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, pooledAt: new Date(基准) } })).id;
    await 排("B已结束项目计划", 销售B, 结束, 5);
    await 排("B公海项目计划", 销售B, 公海, 6);
    const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20 });
    const { 隐藏 } = 滤同事项目计划(全, new Set([A项目]), 销售A);
    expect(隐藏.map((p) => p.subject).sort()).toEqual(["B公海项目计划", "B已结束项目计划", "B项目计划"]);
    const 在推 = new Set((await raw.project.findMany({ where: { id: { in: [...new Set(隐藏.map((p) => p.projectId!))] }, ...在推项目条件 }, select: { id: true } })).map((x) => x.id));
    expect(数同事在推项目的计划(隐藏, 在推)).toBe(1);
  });
  it("页面接线：客户页滤过再标归属，RecordView 只显示条数（标题、负责人、链接不带）", () => {
    const page = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/page.tsx"), "utf8");
    const rv = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/RecordView.tsx"), "utf8");
    expect(page.indexOf("滤同事项目计划(全待办计划")).toBeGreaterThan(0);
    expect(page.indexOf("滤同事项目计划(全待办计划")).toBeLessThan(page.indexOf("标计划归属(待办计划"));
    expect(page).toContain("同事待办数={同事待办数}");
    expect(rv).toMatch(/同事还有 \{同事待办数\} 条待办/);
    expect(page).toContain("滤同事项目计划(全待办计划, 可见项目, me.id, 藏无项目)");
  });
});
