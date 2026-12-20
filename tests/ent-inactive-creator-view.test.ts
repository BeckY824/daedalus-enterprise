/**
 * T-0565 ①（F-086，Even E-1432 同意）：停用（离职）下级建的客户 / 项目，交接前直属上级（市场管理）只读可见、号码可搜。
 * 场景：渠运（市管的直属下级）建了客户、分给销售A，之后停用。
 *  - 市管：客户列表 / 号码搜 / 全局搜 / 项目列表 / 项目详情判定都看得到，改不了；
 *  - 同级销售、别组市管、停用者的别组上级：看不到；
 *  - 渠运名下的客户经离职交接给了销售C 之后：市管不再因此看到（项目同）；
 *  - 渠运没停用的对照：本来就看得到（不变）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0565-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});

const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 能看项目, 能编辑项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 读组织 } from "@/lib/enterprise/org";
import { patchCustomer } from "@/app/(app)/customers/actions";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 读市场并入项目 } from "@/lib/enterprise/market-view-db";

const 市管 = "t565_sg";
const 别组市管 = "t565_sg2";
const 渠运 = "t565_qy"; // 市管的直属下级，后来停用
const 渠运在 = "t565_qy2"; // 市管的直属下级，没停用（对照）
const 同级销售 = "t565_xs";
const 销售A = "t565_xsa";
const 销售C = "t565_xsc";

const 号甲 = "13911110001";
const 号乙 = "13911110002";
const 号丙 = "13911110003";

const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return 以谁的身份(id, fn); };

let 客甲: string; // 渠运建、分给销售A（F-086 本体）
let 客乙: string; // 渠运建、名下，离职交接给销售C 之后
let 客丙: string; // 渠运在 建（没停用，对照）
let P甲: string;
let P乙: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of [
    "EntImportRow", "EntImportBatch", "EntExternalRef", "EntCustomerStateLog", "EntCustomerClock", "CustomerOwnerLog",
    "EntLeadVerifyLog", "EntBlockerLog", "EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer",
    "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch",
    "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool",
    "CustomerClaim", "CustomerCreator", "EntMember", "EntDept",
  ]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);

  for (const id of [市管, 别组市管, 渠运, 渠运在, 同级销售, 销售A, 销售C]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: id !== 渠运 } });
  }
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({
    data: [
      { userId: 市管, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 别组市管, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 渠运, bizRole: "channel_ops", deptId: 市场部, managerId: 市管 },
      { userId: 渠运在, bizRole: "channel_ops", deptId: 市场部, managerId: 市管 },
      { userId: 同级销售, bizRole: "sales" },
      { userId: 销售A, bizRole: "sales" },
      { userId: 销售C, bizRole: "sales" },
    ],
  });
  const 建客 = async (name: string, phone: string, owner: string, creator: string) =>
    (await raw.customer.create({ data: { name, phone: "", salesOwnerId: owner, creator: { create: { userId: creator } }, contacts: { create: { name: `${name}联系人`, phone, isPrimary: true } } } })).id;
  客甲 = await 建客("客户甲", 号甲, 销售A, 渠运);
  客乙 = await 建客("客户乙", 号乙, 销售C, 渠运); // 已交接给销售C
  客丙 = await 建客("客户丙", 号丙, 销售A, 渠运在);
  P甲 = (await raw.project.create({ data: { name: "P-甲", customerId: 客甲, ownerId: 销售A, creatorId: 渠运, phase: "商机", node: "方案敲定" } })).id;
  P乙 = (await raw.project.create({ data: { name: "P-乙", customerId: 客乙, ownerId: 销售C, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  await raw.project.create({ data: { name: "P-丙", customerId: 客丙, ownerId: 销售A, creatorId: 渠运在, phase: "商机", node: "需求确认" } });
  // 客甲是渠运在职时分给销售A（市场分配，不是离职交接）；客乙是渠运停用后经离职交接给销售C
  await raw.customerOwnerLog.create({ data: { customerId: 客甲, userId: 渠运, kind: "market-assign", fromOwnerId: 渠运, toOwnerId: 销售A } });
  await raw.customerOwnerLog.create({ data: { customerId: 客乙, userId: 市管, kind: "deactivate", fromOwnerId: 渠运, toOwnerId: 销售C } });
  await raw.projectNodeLog.create({ data: { projectId: P甲, userId: 渠运, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售A, toPhase: "商机", toNode: "需求确认", reason: "市场分配给销售" } });
  await raw.projectNodeLog.create({ data: { projectId: P乙, userId: 市管, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售C, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
});

beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  invalidateSettingsCache();
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 看客户名 = (id: string) => 作为(id, async () => (await prisma.customer.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name));
const 看项目名 = (id: string) => 作为(id, async () => (await prisma.project.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name));
const 搜号 = (id: string, 号: string) => 作为(id, async () => (await prisma.customer.findMany({ where: { contacts: { some: { phone: { contains: 号 } } } }, select: { name: true } })).map((c) => c.name));

describe("T-0565 ① 停用下级建的客户 / 项目：直属上级（市场管理）只读可见、号码可搜", () => {
  it("上级看得到：客户列表、号码搜、全局搜（客户 + 号码）、项目列表；交接走的和别人的不在", async () => {
    expect(await 看客户名(市管)).toEqual(["客户丙", "客户甲"]);
    expect(await 搜号(市管, 号甲)).toEqual(["客户甲"]);
    expect(await 搜号(市管, 号乙)).toEqual([]);
    const 搜 = await 作为(市管, () => 全局搜索(号甲));
    expect(搜.客户.map((x) => x.name)).toContain("客户甲");
    expect((await 作为(市管, () => 全局搜索(号乙))).客户.map((x) => x.name)).not.toContain("客户乙");
    expect(await 看项目名(市管)).toEqual(["P-丙", "P-甲"]);
  });

  it("项目详情：按编号读，未交接的读得到、交接走的读不到；判定函数同口径（带交接痕时）", async () => {
    expect(await 作为(市管, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBe(P甲);
    expect(await 作为(市管, async () => (await prisma.project.findUnique({ where: { id: P乙 }, select: { id: true } }))?.id)).toBeUndefined();
    expect(await 作为(别组市管, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBeUndefined();
    expect(await 作为(同级销售, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBeUndefined();
    const org = await 读组织();
    const 行 = async (id: string) => 带已加入((await raw.project.findUniqueOrThrow({ where: { id }, select: 权限项目选 })) as never) as never as Parameters<typeof 能看项目>[1];
    expect(能看项目({ id: 市管 }, await 行(P甲), org)).toBe(true);
    expect(能看项目({ id: 市管 }, { ...(await 行(P乙)), 离职交接自: [渠运] }, org)).toBe(false);
    expect(能看项目({ id: 别组市管 }, await 行(P甲), org)).toBe(false);
    expect(能看项目({ id: 同级销售 }, await 行(P甲), org)).toBe(false);
  });

  it("项目页（市场视角那份并入名单）：未交接的在、交接走的不在；别组市管空", async () => {
    const 名单 = await 作为(市管, () => 读市场并入项目(市管));
    expect(名单).toContain(P甲);
    expect(名单).not.toContain(P乙);
    expect(await 作为(别组市管, () => 读市场并入项目(别组市管))).not.toContain(P甲);
  });

  it("只读：上级改不了客户、编辑不了项目", async () => {
    expect((await 作为(市管, () => patchCustomer(客甲, "major", "新"))).ok).toBe(false);
    const org = await 读组织();
    expect(能编辑项目({ id: 市管 }, { ownerId: 销售A, creatorId: 渠运 }, org)).toBe(false);
  });

  it("非上级看不到：同级销售、别组市场管理、停用者本人所在的别的销售", async () => {
    for (const id of [同级销售, 别组市管, 销售C]) {
      expect(await 搜号(id, 号甲), id).toEqual([]);
      expect((await 看客户名(id)).includes("客户甲"), id).toBe(false);
      expect((await 看项目名(id)).includes("P-甲"), id).toBe(false);
    }
  });

  it("交接后旧上级看不到：交接走的客户 / 项目不再因此可见，号码也搜不到", async () => {
    expect((await 看客户名(市管)).includes("客户乙")).toBe(false);
    expect((await 看项目名(市管)).includes("P-乙")).toBe(false);
    expect(await 搜号(市管, 号乙)).toEqual([]);
    expect(await 搜号(销售C, 号乙)).toEqual(["客户乙"]); // 新负责人照常
  });

  it("对照：在职下级建的照旧看得到（行为不变）", async () => {
    expect(await 搜号(市管, 号丙)).toEqual(["客户丙"]);
  });
});
