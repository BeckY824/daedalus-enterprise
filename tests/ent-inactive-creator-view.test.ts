/**
 * T-0565 ①（F-086，Even E-1432 同意）：停用（离职）下级建的客户 / 项目，交接前直属上级（市场管理）只读可见、号码可搜。
 * 场景：渠运（市管的直属下级）建了客户、分给销售A，之后停用。
 *  - 市管：客户列表 / 号码搜 / 全局搜 / 项目列表 / 项目详情判定都看得到，改不了；
 *  - 同级销售、别组市管、停用者的别组上级：看不到；
 *  - 渠运名下的客户经离职交接给了销售C 之后：市管不再因此看到（项目同）；
 *  - 渠运没停用的对照：本来就看得到（不变）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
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
import { 读市场停用建, 读离职交接自, 隔级才看得到 } from "@/lib/enterprise/market-view-db";
import { 项目结算可见 } from "@/app/(app)/customers/[id]/history-data";
import { 结算啥也不见 } from "@/lib/project/settle-words";
import { 读签约日期Action } from "@/app/(app)/projects/sign-date-actions";
import { 回访计划去项目 } from "@/lib/project/after-sale-plan-link";
import { 取AI项目下一步 } from "@/lib/project/next-step-ai";
import { 取补画像记录们 } from "@/lib/project/profile-receipts";
import { 项目画像项 } from "@/lib/enterprise/dict-kinds";
import { 能看的项目 } from "@/app/(app)/customers/[id]/project-zone";
import { 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 只看进度的项目们 } from "@/app/(app)/customers/[id]/project-zone";
import { 停用建客户条件 } from "@/lib/enterprise/offboard-creator";
import { 写能力开关 } from "@/lib/capability-store";
import { 点得开的项目 } from "@/lib/favorites";
import { 读名单项目, 项目页关键词落地条件 } from "@/lib/project/list";
import { TOOLS } from "@/lib/agent/tools";
import { 离职交接不放行条件 } from "@/lib/enterprise/offboard-hidden";
import { 分片 } from "@/lib/sql-chunk";
import { DEFAULT_BUSINESS } from "@/lib/business";
import { 字典of } from "@/lib/project/stage-dict";
import { 读项目费用, 存项目费用值, 只能看话 } from "@/packs/finance/lib/fee-values";

const 市管 = "t565_sg";
const 别组市管 = "t565_sg2";
const 渠运 = "t565_qy"; // 市管的直属下级，后来停用
const 渠运在 = "t565_qy2"; // 市管的直属下级，没停用（对照）
const 同级销售 = "t565_xs";
const 销售A = "t565_xsa";
const 销售C = "t565_xsc";
const 总监 = "t565_zj"; // 市管的上级（也是市场管理）：隔级，不该看到停用者建的
const 市管兼 = "t565_sgj"; // 市场管理 + 销售管理（兼，不是市场视角）：停用直属下级建的项目走「能看项目」放行，补痕的各入口在他身上才测得出
const 渠运乙 = "t565_qy3"; // 市管兼的直属下级，后来停用
const 纯销管 = "t565_psm"; // 销售管理（不兼市场管理）
const 销售乙 = "t565_xsy"; // 纯销管的直属下级，后来停用
const 批量数 = 2100; // 超过原来名单上限 2000 条

const 号甲 = "13911110001";
const 号乙 = "13911110002";
const 号丙 = "13911110003";

const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return 以谁的身份(id, fn); };

let 客甲: string; // 渠运建、分给销售A（F-086 本体）
let 客乙: string; // 渠运建、名下，离职交接给销售C 之后
let 客丙: string; // 渠运在 建（没停用，对照）
let P甲: string;
let P乙: string;
let P丁: string; // 渠运自己建、自己负责、没交接的项目（费用写被拒用）
let 客丁: string; // 渠运建、已进公海（不出）
let 客戊: string; // 别人建的客户，渠运在上面建了项目，项目已离职交接走（交接后旧上级不再因此看到客户）
let 客己: string; // 别人建的客户，渠运在上面建了项目，没交接（对照：看得到）
let 费用字段: string;
let P兼甲: string; // 渠运乙建、没交接（看得到）
let P兼乙: string; // 渠运乙建、离职交接走（看不到）
let P兼交甲: string; // 同 P兼甲，已交付（售后计划链接用）
let P兼交乙: string; // 同 P兼乙，已交付
let 客兼甲: string; // 同级销售建、销售A 负责的客户（市管兼看不到客户，只能靠项目）
let 客兼乙: string;
let 客兼丙: string; // 渠运乙建、销售A 负责、没交接（市管兼看得到）
let 客兼丁: string; // 渠运乙建、已离职交接给销售C（看不到）
let 客销甲: string; // 销售乙（纯销管的停用下属）建、销售A 负责：纯销管看不到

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

  for (const id of [总监, 市管, 别组市管, 渠运, 渠运在, 同级销售, 销售A, 销售C, 市管兼, 渠运乙, 纯销管, 销售乙]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: id !== 渠运 && id !== 渠运乙 && id !== 销售乙 } });
  }
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({
    data: [
      { userId: 总监, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 市管, bizRole: "marketing_mgr", deptId: 市场部, managerId: 总监 },
      { userId: 别组市管, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 渠运, bizRole: "channel_ops", deptId: 市场部, managerId: 市管 },
      { userId: 渠运在, bizRole: "channel_ops", deptId: 市场部, managerId: 市管 },
      { userId: 市管兼, bizRole: "marketing_mgr,sales_mgr", deptId: 市场部 },
      { userId: 渠运乙, bizRole: "channel_ops", deptId: 市场部, managerId: 市管兼 },
      { userId: 纯销管, bizRole: "sales_mgr", deptId: 市场部 },
      { userId: 销售乙, bizRole: "sales", deptId: 市场部, managerId: 纯销管 },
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
  客丁 = await 建客("客户丁", "13911110004", 销售A, 渠运);
  await raw.customerPool.create({ data: { customerId: 客丁 } });
  P丁 = (await raw.project.create({ data: { name: "P-丁", customerId: 客甲, ownerId: 渠运, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  // 别人建的客户 + 渠运建的项目：交接走的（客戊）不命中、没交接的（客己）命中（T-0565 审后：projects.some 要带交接痕）
  客戊 = await 建客("客户戊", "13911110005", 销售C, 同级销售);
  客己 = await 建客("客户己", "13911110006", 销售A, 同级销售);
  const P戊 = (await raw.project.create({ data: { name: "P-戊", customerId: 客戊, ownerId: 销售C, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  await raw.project.create({ data: { name: "P-己", customerId: 客己, ownerId: 销售A, creatorId: 渠运, phase: "商机", node: "需求确认" } });
  await raw.projectNodeLog.create({ data: { projectId: P戊, userId: 市管, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售C, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
  // 超过上限条数：渠运建的客户 2100 条（不在公海、没交接），原来名单截 2000 条、c2 上大半看不到
  const 批 = Array.from({ length: 批量数 }, (_, i) => `t565_b${i}`);
  await raw.customer.createMany({ data: 批.map((id, i) => ({ id, name: `批量客户${String(i).padStart(4, "0")}`, phone: "", salesOwnerId: 销售A })) });
  await raw.customerCreator.createMany({ data: 批.map((id) => ({ customerId: id, userId: 渠运 })) });
  await raw.contact.createMany({ data: 批.map((id, i) => ({ id: `${id}_c`, name: `批量联系人${i}`, phone: `1392${String(i).padStart(7, "0")}`, isPrimary: true, customerId: id })) });
  await raw.customerOwnerLog.create({ data: { customerId: 客甲, userId: 渠运, kind: "market-assign", fromOwnerId: 渠运, toOwnerId: 销售A } });
  await raw.customerOwnerLog.create({ data: { customerId: 客乙, userId: 市管, kind: "deactivate", fromOwnerId: 渠运, toOwnerId: 销售C } });
  await raw.projectNodeLog.create({ data: { projectId: P甲, userId: 渠运, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售A, toPhase: "商机", toNode: "需求确认", reason: "市场分配给销售" } });
  await raw.projectNodeLog.create({ data: { projectId: P乙, userId: 市管, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售C, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
  // 审后可改 a：市管兼 + 渠运乙（停用）：没交接 / 交接走的项目各一个（含已交付的）
  客兼甲 = await 建客("客户兼甲", "13911110021", 销售A, 同级销售);
  客兼乙 = await 建客("客户兼乙", "13911110022", 销售C, 同级销售);
  const 下一步 = new Date(3 * 86400000); // 固定时钟：「今天」= new Date(0)，下一步在三天后（红线 3）
  const 建兼 = async (name: string, customerId: string, ownerId: string, result: string | null) =>
    (await raw.project.create({ data: { name, customerId, ownerId, creatorId: 渠运乙, phase: result ? "订单" : "商机", node: "需求确认", result, signDate: new Date(0), nextStepAt: result ? null : 下一步, nextStepText: result ? null : "约下周回访" } })).id;
  P兼甲 = await 建兼("P-兼甲", 客兼甲, 销售A, null);
  P兼乙 = await 建兼("P-兼乙", 客兼乙, 销售C, null);
  P兼交甲 = await 建兼("P-兼交甲", 客兼甲, 销售A, "成功交付");
  P兼交乙 = await 建兼("P-兼交乙", 客兼乙, 销售C, "成功交付");
  for (const [id, to] of [[P兼乙, 销售C], [P兼交乙, 销售C]] as const) await raw.projectNodeLog.create({ data: { projectId: id, userId: 市管兼, kind: "transfer", fromOwnerId: 渠运乙, toOwnerId: to, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
  for (const id of [P兼甲, P兼乙]) await raw.auditLog.create({ data: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: 销售A, userName: 销售A, summary: "补画像", detail: JSON.stringify({ 画像: { 号: crypto.randomUUID(), 项目: id, 写入: [{ 键: 项目画像项[0].键, 旧: ["旧"], 新: ["新"] }] } }) } });
  客兼丙 = await 建客("客户兼丙", "13911110023", 销售A, 渠运乙);
  客兼丁 = await 建客("客户兼丁", "13911110024", 销售C, 渠运乙);
  await raw.customerOwnerLog.create({ data: { customerId: 客兼丁, userId: 市管兼, kind: "deactivate", fromOwnerId: 渠运乙, toOwnerId: 销售C } });
  客销甲 = await 建客("客户销甲", "13911110025", 销售A, 销售乙);
  await raw.project.create({ data: { name: "P-销甲", customerId: 客销甲, ownerId: 销售A, creatorId: 销售乙, phase: "商机", node: "需求确认" } });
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

const 看客户名 = (id: string) => 作为(id, async () => (await prisma.customer.findMany({ where: { id: { not: { startsWith: "t565_b" } } }, select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name)); // 批量那 2100 条另一条用例看
const 看项目名 = (id: string) => 作为(id, async () => (await prisma.project.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name));
const 搜号 = (id: string, 号: string) => 作为(id, async () => (await prisma.customer.findMany({ where: { contacts: { some: { phone: { contains: 号 } } } }, select: { name: true } })).map((c) => c.name));

describe("T-0565 ① 停用下级建的客户 / 项目：直属上级（市场管理）只读可见、号码可搜", () => {
  it("上级看得到：客户列表、号码搜、全局搜（客户 + 号码）、项目列表；交接走的和别人的不在", async () => {
    expect(await 看客户名(市管)).toEqual(["客户丁", "客户丙", "客户己", "客户甲"]); // 客户丁 在公海（人人看得到）
    expect(await 搜号(市管, 号甲)).toEqual(["客户甲"]);
    expect(await 搜号(市管, 号乙)).toEqual([]);
    const 搜 = await 作为(市管, () => 全局搜索(号甲));
    expect(搜.客户.map((x) => x.name)).toContain("客户甲");
    expect((await 作为(市管, () => 全局搜索(号乙))).客户.map((x) => x.name)).not.toContain("客户乙");
    expect(await 看项目名(市管)).toEqual(["P-丁", "P-丙", "P-己", "P-甲"]);
  });

  it("项目详情：按编号读，未交接的读得到、交接走的读不到；判定函数同口径（带交接痕时）", async () => {
    expect(await 作为(市管, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBe(P甲);
    expect(await 作为(市管, async () => (await prisma.project.findUnique({ where: { id: P乙 }, select: { id: true } }))?.id)).toBeUndefined();
    expect(await 作为(别组市管, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBeUndefined();
    expect(await 作为(同级销售, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBeUndefined();
    const org = await 读组织();
    const 行 = async (id: string) => 带已加入((await raw.project.findUniqueOrThrow({ where: { id }, select: 权限项目选 })) as never) as never as Parameters<typeof 能看项目>[1];
    expect(能看项目({ id: 市管 }, await 行(P甲), org)).toBe(false); // 没带交接痕 = 判看不到（审后 b：漏带只多挡）
    expect(能看项目({ id: 市管 }, { ...(await 行(P甲)), 离职交接自: [] }, org)).toBe(true);
    expect(能看项目({ id: 市管 }, { ...(await 行(P乙)), 离职交接自: [渠运] }, org)).toBe(false);
    expect(能看项目({ id: 别组市管 }, await 行(P甲), org)).toBe(false);
    expect(能看项目({ id: 同级销售 }, await 行(P甲), org)).toBe(false);
  });

  it("项目页（市场项目条件的停用下级）：上级有停用直属下级编号、别组 / 隔级的没有；项目列表里未交接的在、交接走的不在", async () => {
    expect(await 作为(市管, () => 读市场停用建(市管))).toEqual([渠运]);
    expect(await 作为(别组市管, () => 读市场停用建(别组市管))).toEqual([]);
    expect(await 作为(总监, () => 读市场停用建(总监))).toEqual([]);
    const 名 = await 看项目名(市管);
    expect(名).toContain("P-甲");
    expect(名).not.toContain("P-乙");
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

  it("停用者建的项目挂在别人建的客户上：项目离职交接走后，客户（含号码搜）旧上级看不到；没交接的照旧看得到", async () => {
    expect(await 搜号(市管, "13911110005")).toEqual([]);
    expect((await 看客户名(市管)).includes("客户戊")).toBe(false);
    expect((await 作为(市管, () => 全局搜索("13911110005"))).客户.map((x) => x.name)).not.toContain("客户戊");
    expect(await 搜号(市管, "13911110006")).toEqual(["客户己"]);
    expect(await 搜号(销售C, "13911110005")).toEqual(["客户戊"]); // 新负责人照常
  });

  it("全局搜索项目组（T-0491 并 T-0565 / T-0643）：接任人搜得到离职交接的项目（带交接痕判），旧上级搜不到；没交接的照旧；「看全部」的超按同一判定数", async () => {
    // 按组织看客户关着：数据层不再替这一组挡离职交接走的，只靠 滤能开 里的交接痕（T-0643）
    const 设开 = async (v: boolean) => { await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: String(v) }, create: { key: 规则.按组织看客户.key, value: String(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
    await 设开(false);
    try {
      const 项目名们 = async (id: string, q: string) => (await 作为(id, () => 全局搜索(q))).项目.map((x) => x.name);
      expect(await 项目名们(销售C, "P-兼乙")).toEqual(["P-兼乙"]); // 接任人（现负责人）：看得到
      expect(await 项目名们(市管兼, "P-兼乙")).toEqual([]); // 停用下级建的、交接走了：旧上级不再因此看到
      expect(await 项目名们(市管兼, "P-兼甲")).toEqual(["P-兼甲"]); // 没交接：旧上级（销售管理那条线）照旧看得到
      expect(await 项目名们(市管, "P-乙")).toEqual([]); // 市场管理：交接走的本来就不在
      // 超过每组上限的交接批：展示与「超」同一判定（旧上级 0 条不出「看全部」，接任人 7 条出）
      const 批 = Array.from({ length: 7 }, (_, i) => `t491_h${i}`);
      for (const id of 批) {
        await raw.project.create({ data: { id, name: `交接批${id}`, customerId: 客兼乙, ownerId: 销售C, creatorId: 渠运乙, phase: "商机", node: "需求确认" } });
        await raw.projectNodeLog.create({ data: { projectId: id, userId: 市管兼, kind: "transfer", fromOwnerId: 渠运乙, toOwnerId: 销售C, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
      }
      try {
        const 旧上级 = await 作为(市管兼, () => 全局搜索("交接批t491"));
        expect(旧上级.项目).toEqual([]);
        expect(旧上级.超?.项目).toBe(false);
        const 接任 = await 作为(销售C, () => 全局搜索("交接批t491"));
        expect(接任.项目.length).toBe(6);
        expect(接任.超?.项目).toBe(true);
      } finally {
        await raw.projectNodeLog.deleteMany({ where: { projectId: { in: 批 } } });
        await raw.project.deleteMany({ where: { id: { in: 批 } } });
      }

    } finally {
      await 设开(true);
    }
  });

  it("对照：在职下级建的照旧看得到（行为不变）", async () => {
    expect(await 搜号(市管, 号丙)).toEqual(["客户丙"]);
  });

  it("离职交接痕：详情页懒取（只有停用创建人的直属上级才查），带了交接走的不放行；别人不查、回空", async () => {
    const org = await 读组织();
    expect(await 读离职交接自(org, 市管, { id: P乙, creatorId: 渠运 })).toEqual([渠运]);
    expect(await 读离职交接自(org, 市管, { id: P甲, creatorId: 渠运 })).toEqual([]); // 市场分配给销售，不是离职交接
    expect(await 读离职交接自(org, 别组市管, { id: P乙, creatorId: 渠运 })).toEqual([]); // 不是他的下级，不查
    const 乙行 = 带已加入(await raw.project.findUniqueOrThrow({ where: { id: P乙 }, select: 权限项目选 })) as never as Parameters<typeof 能看项目>[1];
    expect(能看项目({ id: 市管 }, { ...乙行, 离职交接自: await 读离职交接自(org, 市管, { id: P乙, creatorId: 渠运 }) }, org)).toBe(false);
  });

  it("隔级上级看不到：直属上级的上级（也是市场管理）看不到停用下级建的客户、号码、项目", async () => {
    expect(await 搜号(总监, 号甲)).toEqual([]);
    expect((await 看客户名(总监)).includes("客户甲")).toBe(false);
    expect(await 作为(总监, () => prisma.customer.count({ where: { id: { startsWith: "t565_b" } } }))).toBe(0);
    expect((await 看项目名(总监)).includes("P-甲")).toBe(false);
    const org = await 读组织();
    const 行 = await raw.project.findUniqueOrThrow({ where: { id: P甲 }, select: 权限项目选 });
    expect(能看项目({ id: 总监 }, 带已加入(行) as never, org)).toBe(false);
  });

  it("公海里的不出：条件里不含已进公海的、交接走的客户（公海客户本来人人看得到，这里钉条件本身）", async () => {
    const 中 = new Set((await raw.customer.findMany({ where: { OR: 停用建客户条件([渠运]) as never }, select: { id: true } })).map((c) => c.id));
    expect(中.has(客丁)).toBe(false);
    expect(中.has(客乙)).toBe(false);
    expect(中.has(客甲)).toBe(true);
    expect(中.has(客己)).toBe(true); // 项目挂在别人建的客户上、没交接：命中
    expect(中.has(客戊)).toBe(false); // 项目挂在别人建的客户上、已离职交接走：不命中
    expect(中.size).toBe(批量数 + 2);
  });

  it("超过原名单上限（2000）条：停用下级建了 2100 条客户，直属上级全都看得到、号码都搜得到", async () => {
    const 数 = await 作为(市管, () => prisma.customer.count({ where: { id: { startsWith: "t565_b" } } }));
    expect(数).toBe(批量数);
    expect(await 搜号(市管, `1392${String(批量数 - 1).padStart(7, "0")}`)).toEqual([`批量客户${批量数 - 1}`]);
    expect(await 搜号(市管, `1392${String(0).padStart(7, "0")}`)).toEqual(["批量客户0000"]);
    expect(await 作为(同级销售, () => prisma.customer.count({ where: { id: { startsWith: "t565_b" } } }))).toBe(0);
  });

  it("费用值：停用下级自己建、自己负责、未交接的项目，直属上级（市场管理）只读——存值被拒、读出来「能填」为否", async () => {
    await 写能力开关("finance-mgmt", true);
    invalidateSettingsCache();
    费用字段 ??= (await raw.entCustomFeeField.create({ data: { name: "物流费用", sortOrder: 1, fillRoles: JSON.stringify(["marketing_mgr", "sales"]) } })).id;
    const 读 = await 作为(市管, () => 读项目费用({ id: 市管 }, P丁));
    expect(读.ok).toBe(true);
    if (读.ok) { expect(读.字段们.length).toBeGreaterThan(0); expect(读.字段们.every((f) => f.能填 === false)).toBe(true); }
    expect(await 作为(市管, () => 存项目费用值({ id: 市管, name: "市管" }, P丁, 费用字段, 5))).toEqual({ ok: false, error: 只能看话 });
    expect(await raw.entProjectFeeValue.count({ where: { projectId: P丁 } })).toBe(0);
  });
});

describe("T-0643「按组织看客户」关着：项目列表 / 搜索只靠 能看项目 放行，离职交接走的不再对旧上级露出", () => {
  const 关着 = async () => { await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: "false" } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 开着 = async () => { await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: "true" } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  it("全局搜索（项目组）：交接走的 P-乙 搜不到，没交接的 P-甲 和 P-丙 同口径", async () => {
    await 关着();
    try {
      expect((await 作为(市管, () => 全局搜索("P-乙"))).项目.map((x) => x.name)).not.toContain("P-乙");
      // 审后①：市管是市场视角，P-甲 和在职直属建的 P-丙 一样只看进度（点开转向客户页），搜不出；原先靠「误算隔级」才搜得出、点开 404
      expect((await 作为(市管, () => 全局搜索("P-甲"))).项目.map((x) => x.name)).not.toContain("P-甲");
      expect((await 作为(市管, () => 全局搜索("P-丙"))).项目.map((x) => x.name)).not.toContain("P-丙");
    } finally { await 开着(); }
  });
  it("左栏收藏（点得开的项目）：交接走的 P-乙 点不开（旧上级是市场视角，只看进度的本来就被市场挡，这条是双保险）", async () => {
    await 关着();
    try {
      const 乙 = (await raw.project.findFirstOrThrow({ where: { name: "P-乙" }, select: { id: true } })).id;
      expect((await 作为(市管, () => 点得开的项目({ id: 市管 }, [P甲, 乙]))).map((x) => x.name)).not.toContain("P-乙");
    } finally { await 开着(); }
  });
  it("项目名单（读名单项目）：市场管理的名单限在「负责人在圈内」的项目，旧上级本来就进不了这条（证据，不是漏洞）；交接走的照样不在", async () => {
    await 关着();
    try {
      const 名 = (await 作为(市管, () => 读名单项目({ id: 市管 }, 字典of(true)))).rows.map((r) => r.name);
      expect(名).not.toContain("P-乙");
      expect(名).not.toContain("P-戊");
    } finally { await 开着(); }
  });
});

describe("T-0718「按组织看客户」关着：项目页关键词列表 / 筛选、AI 问数（含 MCP 同一批工具）与全局搜索、详情同一判定，离职交接走的不再对旧上级露出", () => {
  const 设 = async (v: boolean) => { await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: String(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 列表名 = (id: string, 词: string) => 作为(id, async () => (await prisma.project.findMany({ where: await 项目页关键词落地条件({ id, role: "SALES" }, 词), select: { name: true }, orderBy: { name: "asc" } })).map((p) => p.name));
  const 问数名 = async (id: string, 词: string) => {
    const r = await 作为(id, () => TOOLS.find((x) => x.name === "list_projects")!.run({ keyword: 词 }, { userId: id, userName: id, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] }));
    return JSON.stringify(r.data ?? r);
  };
  it("关着：旧上级（兼销管的市管）项目页关键词列表没有交接走的 P-兼乙 / P-兼交乙，没交接的照旧在；全局搜索同一结果", async () => {
    await 设(false);
    try {
      const 名 = await 列表名(市管兼, "P-兼");
      expect(名).toEqual(expect.arrayContaining(["P-兼交甲", "P-兼甲"]));
      expect(名).not.toContain("P-兼乙");
      expect(名).not.toContain("P-兼交乙");
      expect((await 作为(市管兼, () => 全局搜索("P-兼乙"))).项目.map((x) => x.name)).toEqual([]); // 列表和搜索一致
      const 问 = await 问数名(市管兼, "P-兼");
      expect(问).toContain("P-兼甲");
      expect(问).not.toContain("P-兼乙");
      expect(问).not.toContain("P-兼交乙");
    } finally { await 设(true); }
  });
  it("关着：接手人（现负责人）照常列得出；接手人就是旧上级本人（能看项目另有路径）也照常列", async () => {
    await 设(false);
    try {
      expect(await 列表名(销售C, "P-兼乙")).toEqual(["P-兼乙"]);
      const id = "t718_self";
      await raw.project.create({ data: { id, name: "P-自接", customerId: 客兼乙, ownerId: 市管兼, creatorId: 渠运乙, phase: "商机", node: "需求确认" } });
      await raw.projectNodeLog.create({ data: { projectId: id, userId: 市管兼, kind: "transfer", fromOwnerId: 渠运乙, toOwnerId: 市管兼, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
      try {
        expect(await 列表名(市管兼, "P-自接")).toEqual(["P-自接"]);
        expect((await 作为(市管兼, () => 全局搜索("P-自接"))).项目.map((x) => x.name)).toEqual(["P-自接"]); // 搜索同判
      } finally {
        await raw.projectNodeLog.deleteMany({ where: { projectId: id } });
        await raw.project.delete({ where: { id } });
      }
    } finally { await 设(true); }
  });
  it("开着（c2 现状）：不加这一条，列表结果与改前一致（交接走的由数据层本来就挡）", async () => {
    const 名 = await 列表名(市管兼, "P-兼");
    expect(名).not.toContain("P-兼乙");
    expect(名).not.toContain("P-兼交乙");
    expect(名).toEqual(expect.arrayContaining(["P-兼交甲", "P-兼甲"]));
  });
});

describe("T-0718 审后：交接挡的 SQL 参数数不随项目数增长（超 999 不报 P2029）；AI 问数的 query_records 项目表 / query_metric 同口径", () => {
  const 设 = async (v: boolean) => { await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: String(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 列表名 = (id: string, 词: string) => 作为(id, async () => (await prisma.project.findMany({ where: await 项目页关键词落地条件({ id, role: "SALES" }, 词), select: { name: true }, orderBy: { name: "asc" } })).map((p) => p.name));
  const ctx = (id: string) => ({ userId: id, userName: id, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
  const 工具 = (name: string, id: string, args: Record<string, unknown>) => 作为(id, () => TOOLS.find((x) => x.name === name)!.run(args, ctx(id)));
  /** 造 数 个渠运乙（停用）建、交接给 接手 的项目，名 前缀+序号（每 100 个一批写，守 createMany 的参数上限） */
  const 造 = async (前缀: string, 数: number, 接手: string) => {
    const ids = Array.from({ length: 数 }, (_, i) => `t718_${前缀}${i}`);
    for (const 段 of 分片(ids, 100)) {
      await raw.project.createMany({ data: 段.map((id) => ({ id, name: `P-${id.slice(5)}`, customerId: 客兼乙, ownerId: 接手, creatorId: 渠运乙, phase: "商机", node: "需求确认" })) });
      await raw.projectNodeLog.createMany({ data: 段.map((id) => ({ projectId: id, userId: 市管兼, kind: "transfer", fromOwnerId: 渠运乙, toOwnerId: 接手, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" })) });
    }
    return ids;
  };
  const 清 = async () => {
    await raw.projectNodeLog.deleteMany({ where: { projectId: { startsWith: "t718_" } } });
    await raw.project.deleteMany({ where: { id: { startsWith: "t718_" } } });
  };
  const 下属 = "t718_sub";
  beforeAll(async () => {
    await raw.user.create({ data: { id: 下属, email: `${下属}@x.com`, name: 下属, password: "x", role: "SALES", active: true } });
    const 部 = (await raw.entMember.findFirstOrThrow({ where: { userId: 市管兼 }, select: { deptId: true } })).deptId;
    await raw.entMember.create({ data: { userId: 下属, bizRole: "sales", deptId: 部, managerId: 市管兼 } });
    忘掉企业版范围();
  });
  afterAll(async () => { await 清(); await raw.entMember.deleteMany({ where: { userId: 下属 } }); await raw.user.delete({ where: { id: 下属 } }); 忘掉企业版范围(); });
  beforeEach(async () => { await 清(); await 设(false); });
  afterEach(async () => { await 设(true); await 清(); });

  it("交接走的项目 1100 个（远超 999）：列表、list_projects 都不报错、一个不露；接手人是旧上级本人的照常列（放行名单短 → 按放行名单写）", async () => {
    const 走 = await 造("批走", 1100, 销售C);
    const 自 = await 造("批自", 3, 市管兼);
    expect(走.length).toBe(1100);
    expect(await 列表名(市管兼, "P-批")).toEqual(自.map((id) => `P-${id.slice(5)}`).sort());
    const 问 = JSON.stringify((await 工具("list_projects", 市管兼, { keyword: "P-批" })).data);
    expect(问).toContain("P-批自0");
    expect(问).not.toContain("P-批走");
  });
  it("参数个数不随项目数增长：交接走 1100 个，并进 where 的那条里数组元素总数没超一个小常数（SQLite 一句 999 参数的上限，F-057 同路径）", async () => {
    await 造("批走", 1100, 销售C);
    await 造("批自", 3, 市管兼);
    const 数参 = (x: unknown): number => Array.isArray(x) ? x.reduce<number>((n, v) => n + 数参(v), 0) : x && typeof x === "object" ? Object.values(x).reduce<number>((n, v) => n + 数参(v), 0) : typeof x === "string" ? 1 : 0;
    const 条件 = await 作为(市管兼, () => 离职交接不放行条件({ id: 市管兼 }));
    expect(条件).not.toBeNull();
    expect(数参(条件)).toBeLessThan(50);
  });
  it("交接走的和放行的都超上限（各 350）：不报错、一个交接走的也不露；放行的这时一并先挡（宁可少列、不漏挡，列表上限策略）", async () => {
    await 造("批走", 350, 销售C);
    await 造("批自", 350, 市管兼);
    expect(await 列表名(市管兼, "P-批")).toEqual([]);
  });
  it("边界：交接走的刚好 300 个（按挡的名单写）和 301 个（改按放行名单写），结果一样：走的不露、放行的在", async () => {
    for (const 数 of [300, 301]) {
      await 清();
      await 造("批走", 数, 销售C);
      await 造("批自", 2, 市管兼);
      expect(await 列表名(市管兼, "P-批"), `走 ${数}`).toEqual(["P-批自0", "P-批自1"]);
    }
  });
  it("接手人是旧上级的另一个（在职）直属下属：照常列出，不当成交接走的挡掉", async () => {
    await 造("批下", 2, 下属);
    expect(await 列表名(市管兼, "P-批下")).toEqual(["P-批下0", "P-批下1"]);
  });
  it("query_records 项目表：关着时同项目页，交接走的项目不列、总数也不数；接手人是自己的照常；开着不变", async () => {
    await 造("批走", 1100, 销售C);
    await 造("批自", 2, 市管兼);
    const 查 = (id: string) => 工具("query_records", id, { 表: "项目", 条件: [{ 字段: "名称", 运算: "包含", 值: "P-批" }] });
    const r = await 查(市管兼);
    const 文 = JSON.stringify(r.data);
    expect(文).toContain("P-批自0");
    expect(文).not.toContain("P-批走");
    expect((r.data as { 总数: number }).总数).toBe(2);
    await 设(true);
    expect(JSON.stringify((await 查(市管兼)).data)).not.toContain("P-批走"); // 开着：数据层本来就挡，挡的是同一批
  });
  it("query_metric 签约单数：关着时不把交接走的算进旧上级看到的数（P-兼交乙 是交接走的已交付订单）；接手人是自己的照算；开着同数", async () => {
    const 数 = async () => JSON.stringify(((await 工具("query_metric", 市管兼, { metric: "contract_count", groupBy: null, from: null, to: null })).data as { rows: unknown }).rows);
    const 关着 = await 数();
    await 设(true);
    const 开着 = await 数();
    expect(关着).toBe(开着);
  });
  it("开着（c2 现状）：交接挡不查库（project.findMany 一次都没调）", async () => {
    await 设(true);
    const 谱 = vi.spyOn(raw.project, "findMany");
    try {
      expect(await 作为(市管兼, () => 离职交接不放行条件({ id: 市管兼 }))).toBeNull();
      expect(谱.mock.calls.filter(([a]) => JSON.stringify(a ?? {}).includes("logs"))).toEqual([]); // 找交接走项目的那一查（带 logs 条件）一次都没发；别处读组织的查不算
    } finally { 谱.mockRestore(); }
  });
});

describe("T-0565 审后必改①：停用直属下级建的项目对直属上级不算「隔级」，项目页去向 / 全局搜 / 客户页项目区和在职直属建的同口径", () => {
  const 行 = async (id: string) => 带已加入(await raw.project.findUniqueOrThrow({ where: { id }, select: 权限项目选 })) as never as Parameters<typeof 能看项目>[1];
  const P丙 = async () => (await raw.project.findFirstOrThrow({ where: { name: "P-丙" }, select: { id: true } })).id;
  it("隔级才看得到：停用直属下级建的 P-甲、在职直属下级建的 P-丙都不是隔级（正文不遮）", async () => {
    const org = await 读组织();
    expect(隔级才看得到({ id: 市管 }, { ...(await 行(P甲)), 离职交接自: [] }, org)).toBe(false);
    expect(隔级才看得到({ id: 市管 }, await 行(await P丙()), org)).toBe(false);
  });
  it("项目页去向：P-甲 和 P-丙 一样转向客户页项目区（点评进展链接、直接输网址不再落 404）；交接走的 P-乙 是「无」", async () => {
    const 甲 = await 作为(市管, () => 项目页去向({ id: 市管, name: 市管, email: "", role: "SALES", title: "", avatar: null } as never, P甲));
    const 丙 = await 作为(市管, async () => 项目页去向({ id: 市管 } as never, await P丙()));
    expect(丙.种).toBe("转向");
    expect(甲.种).toBe("转向");
    expect((await 作为(市管, () => 项目页去向({ id: 市管 } as never, P乙))).种).toBe("无");
  });
  it("全局搜（项目组）：P-甲 和 P-丙 同口径（都进不了详情的不出）", async () => {
    const 名 = async (q: string) => (await 作为(市管, () => 全局搜索(q))).项目.map((x) => x.name);
    expect((await 名("P-甲")).includes("P-甲")).toBe((await 名("P-丙")).includes("P-丙"));
  });
  it("客户页项目区「只看进度」那一行：停用下级建的 P-甲 和 P-丙 一样列出；交接走的 P-乙 / P-戊 不列", async () => {
    const 用户 = { id: 市管, name: 市管, email: `${市管}@x.com`, role: "SALES", title: "", avatar: null } as never;
    const 丙客 = (await raw.project.findUniqueOrThrow({ where: { id: await P丙() }, select: { customerId: true } })).customerId!;
    const 名 = (客: string) => 作为(市管, async () => (await 只看进度的项目们(用户, 客, [])).map((x) => x.name));
    expect(await 名(丙客)).toContain("P-丙");
    expect(await 名(客甲)).toContain("P-甲");
    expect(await 名(客乙)).not.toContain("P-乙");
  });
});

describe("T-0565 审后可改 a：补交接痕的各入口，交接走的不放行、没交接的照放（市管兼 = 市场管理 + 销售管理，不被市场视角挡在前面）", () => {
  const 用户 = { id: 市管兼, name: 市管兼, email: `${市管兼}@x.com`, role: "SALES", title: "", avatar: null } as never;
  // 不进 以谁的身份 的数据层限定：数据层只对市场视角放停用建（市管兼本来就查不出），这里单测各入口自己的「能看项目 + 交接痕」那一道
  const 不限定 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return fn(); };
  it("结算可见（项目结算可见）", async () => {
    expect(await 不限定(市管兼, () => 项目结算可见(用户, P兼乙))).toEqual(结算啥也不见);
    expect(await 不限定(市管兼, () => 项目结算可见(用户, P兼甲))).toBeDefined(); // 兼角色只读：金额本来就不露，这里只钉「交接走的」和「没交接的」走同一函数不报错
  });
  it("签约日（读签约日期Action）", async () => {
    expect(((await 不限定(市管兼, () => 读签约日期Action(P兼乙))) as { 日期?: string | null }).日期).toBeNull();
    expect(((await 不限定(市管兼, () => 读签约日期Action(P兼甲))) as { 日期?: string | null }).日期).not.toBeNull();
  });
  it("补画像回执（取补画像记录们）", async () => {
    expect(await 不限定(市管兼, () => 取补画像记录们(P兼乙, undefined, { id: 市管兼, role: "SALES" } as never))).toEqual([]);
    expect((await 不限定(市管兼, () => 取补画像记录们(P兼甲, undefined, { id: 市管兼, role: "SALES" } as never))).length).toBeGreaterThan(0);
  });
  it("售后计划链接（回访计划去项目）", async () => {
    const 去 = await 不限定(市管兼, () => 回访计划去项目([{ id: "j1", customerId: 客兼甲, afterSaleProjectId: P兼交甲 }, { id: "j2", customerId: 客兼乙, afterSaleProjectId: P兼交乙 }], () => ({ id: 市管兼, role: "SALES" })));
    expect(去.has("j1")).toBe(true);
    expect(去.has("j2")).toBe(false);
  });
  it("AI 下一步（取AI项目下一步）", async () => {
    const 名 = (await 不限定(市管兼, () => 取AI项目下一步({ 我: { id: 市管兼, role: "SALES" }, now: new Date(0) }))).今起.map((x) => x.项目);
    expect(名).toContain("P-兼甲");
    expect(名).not.toContain("P-兼乙");
  });
  it("客户页项目区（能看的项目）", async () => {
    const 集 = await 不限定(市管兼, () => 能看的项目(用户, [P兼甲, P兼乙]));
    expect(集.has(P兼甲)).toBe(true);
    expect(集.has(P兼乙)).toBe(false);
  });
  it("守卫（审后 b）：没带交接痕 = 判看不到；带空痕 = 放行；在职下级、本人、销售管理的路径不受影响", async () => {
    const org = await 读组织();
    const r = (await raw.project.findUniqueOrThrow({ where: { id: P兼甲 }, select: 权限项目选 })) as never;
    const 行 = 带已加入(r) as never as Parameters<typeof 能看项目>[1];
    expect(能看项目({ id: 市管兼 }, 行, org)).toBe(false);
    expect(能看项目({ id: 市管兼 }, { ...行, 离职交接自: [] }, org)).toBe(true);
    expect(能看项目({ id: 销售A }, 行, org)).toBe(true); // 负责人本人，不带痕也放行
    const 丙 = 带已加入(await raw.project.findFirstOrThrow({ where: { name: "P-丙" }, select: 权限项目选 })) as never as Parameters<typeof 能看项目>[1];
    expect(能看项目({ id: 市管 }, 丙, org)).toBe(true); // 在职直属下级建的，不带痕也放行
  });
});

describe("T-0565 续：兼销售管理的市场管理，数据层（客户列表 / 项目列表 / 全局搜）取两种身份并集，看得到停用直属下级建的未交接客户 / 项目，只读", () => {
  const 兼名 = (names: string[]) => names.filter((n) => /兼/.test(n));
  it("兼销管的市管：客户列表、项目列表、号码搜、全局搜看得到未交接的；交接走的看不到", async () => {
    expect(兼名(await 看客户名(市管兼))).toEqual(["客户兼丙", "客户兼甲"]);
    expect(兼名(await 看项目名(市管兼))).toEqual(["P-兼交甲", "P-兼甲"]);
    expect(await 搜号(市管兼, "13911110023")).toEqual(["客户兼丙"]);
    expect(await 搜号(市管兼, "13911110024")).toEqual([]);
    expect(await 搜号(市管兼, "13911110022")).toEqual([]);
    expect((await 作为(市管兼, () => 全局搜索("13911110023"))).客户.map((x) => x.name)).toContain("客户兼丙");
    expect((await 作为(市管兼, () => 全局搜索("13911110024"))).客户.map((x) => x.name)).not.toContain("客户兼丁");
  });
  it("只读：兼销管的市管改不了这些客户", async () => {
    expect((await 作为(市管兼, () => patchCustomer(客兼丙, "major", "新"))).ok).toBe(false);
  });
  it("纯销售管理（不兼市场管理）看不到停用下属建的、别人负责的客户 / 项目", async () => {
    expect(await 搜号(纯销管, "13911110025")).toEqual([]);
    expect((await 看客户名(纯销管)).includes("客户销甲")).toBe(false);
    expect((await 看项目名(纯销管)).includes("P-销甲")).toBe(false);
  });
});
