/**
 * T-0565 ②（E-1456）：岗位接任。系统里没有「岗位」，只有 EntMember.managerId，停用者的 managerId 冻结为停用前上级；
 * 管理员做「岗位接任」（原岗位人 → 接任者，可一并把在职下属改挂接任者）后，接任者按只读看到原岗位人名下停用成员建的客户 / 项目。
 * 场景：老岗（市场管理，已停用）的下属渠运（已停用）建了客户 / 项目，渠运在（在职）是老岗的在职下属；接任者、接任者的上级、同级、二级接任者。
 *  - 登记前：接任者什么都看不到；登记后：客户列表 / 号码搜 / 全局搜 / 项目列表 / 详情判定都看得到，只读；
 *  - 接任者的上级（也是市场管理）、同级、原岗位人别的下属：不因此多看；交接走的不看；
 *  - 多级链 A→B→C：C 也看 A 的停用下属；不许自己接自己、不许成环；
 *  - 操作权限：只有能改组织架构的总管理能做；在职下属改挂在同一事务里。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0565b-"));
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
import { 读市场停用建 } from "@/lib/enterprise/market-view-db";
import { 岗位接任 } from "@/app/(app)/settings/post-handover-actions";
import { 遮金额的下级们 } from "@/lib/project/amount-mask";
import { 建接任表, 前任们of, 接任问题 } from "@/lib/enterprise/post-handover-core";

const 老岗 = "t565b_old"; // 原岗位人（市场管理，已停用）
const 渠运 = "t565b_qy"; // 老岗的直属下属，已停用，建了客户 / 项目
const 渠运在 = "t565b_qy2"; // 老岗的在职直属下属（改挂用）
const 接任者 = "t565b_succ"; // 市场管理，老岗的接任者
const 接任上级 = "t565b_boss"; // 接任者的上级（市场管理）
const 同级 = "t565b_peer"; // 接任者的同级（市场管理，同一上级）
const 二级接任 = "t565b_succ2"; // 接任者再被接任（A→B→C 的 C）
const 别岗 = "t565b_other"; // 别的岗位人（市场管理，已停用）
const 别岗下属 = "t565b_oq"; // 别岗的停用下属，建了客户
const 总管理 = "t565b_dir"; // 能改组织架构
const 不管设置 = "t565b_dir2"; // 总管理但勾了「不管设置」
const 销售A = "t565b_xsa";
const 销售C = "t565b_xsc";
const 普通销售 = "t565b_xs";

const 号甲 = "13911120001"; // 渠运建，没交接
const 号乙 = "13911120002"; // 渠运建，已离职交接给销售C
const 号丙 = "13911120003"; // 别岗下属建
const 号丁 = "13911120004"; // 渠运在（在职）建

const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return 以谁的身份(id, fn); };
/** 以某人身份调动作（动作自己判权限，不套数据层限定） */
const 动作作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return fn(); };

let 客甲: string; let 客乙: string; let 客丙: string; let 客丁: string;
let P甲: string; let P乙: string; let P丙: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_CROSS_REQ_CACHE = "0"; // 组织表跨请求记住按库指纹，这里换了库连接串，不跨请求记
  delete process.env.DESKTOP_LOCAL;
  for (const t of [
    "EntImportRow", "EntImportBatch", "EntExternalRef", "EntCustomerStateLog", "EntCustomerClock", "CustomerOwnerLog",
    "EntLeadVerifyLog", "EntBlockerLog", "EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer",
    "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch",
    "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool",
    "CustomerClaim", "CustomerCreator", "EntMember", "EntDept", "EntPostHandover",
  ]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);

  const 停用们 = new Set([老岗, 渠运, 别岗, 别岗下属]);
  for (const id of [老岗, 渠运, 渠运在, 接任者, 接任上级, 同级, 二级接任, 别岗, 别岗下属, 总管理, 不管设置, 销售A, 销售C, 普通销售]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: !停用们.has(id) } });
  }
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({
    data: [
      { userId: 接任上级, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 老岗, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 接任者, bizRole: "marketing_mgr", deptId: 市场部, managerId: 接任上级 },
      { userId: 同级, bizRole: "marketing_mgr", deptId: 市场部, managerId: 接任上级 },
      { userId: 二级接任, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 渠运, bizRole: "channel_ops", deptId: 市场部, managerId: 老岗 },
      { userId: 渠运在, bizRole: "channel_ops", deptId: 市场部, managerId: 老岗 },
      { userId: 别岗, bizRole: "marketing_mgr", deptId: 市场部 },
      { userId: 别岗下属, bizRole: "channel_ops", deptId: 市场部, managerId: 别岗 },
      { userId: 总管理, bizRole: "director" },
      { userId: 不管设置, bizRole: "director", noSettings: true },
      { userId: 销售A, bizRole: "sales" },
      { userId: 销售C, bizRole: "sales" },
      { userId: 普通销售, bizRole: "sales" },
    ],
  });
  const 建客 = async (name: string, phone: string, owner: string, creator: string) =>
    (await raw.customer.create({ data: { name, phone: "", salesOwnerId: owner, creator: { create: { userId: creator } }, contacts: { create: { name: `${name}联系人`, phone, isPrimary: true } } } })).id;
  客甲 = await 建客("客户甲", 号甲, 销售A, 渠运);
  客乙 = await 建客("客户乙", 号乙, 销售C, 渠运);
  客丙 = await 建客("客户丙", 号丙, 销售A, 别岗下属);
  客丁 = await 建客("客户丁", 号丁, 销售A, 渠运在);
  P甲 = (await raw.project.create({ data: { name: "P-甲", customerId: 客甲, ownerId: 销售A, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  P乙 = (await raw.project.create({ data: { name: "P-乙", customerId: 客乙, ownerId: 销售C, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  P丙 = (await raw.project.create({ data: { name: "P-丙", customerId: 客丙, ownerId: 销售A, creatorId: 别岗下属, phase: "商机", node: "需求确认" } })).id;
  await raw.project.create({ data: { name: "P-丁", customerId: 客丁, ownerId: 销售A, creatorId: 渠运在, phase: "商机", node: "需求确认" } });
  await raw.projectNodeLog.create({ data: { projectId: P乙, userId: 总管理, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售C, toPhase: "商机", toNode: "需求确认", reason: "离职交接：原负责人 → 接手人" } });
  await raw.customerOwnerLog.create({ data: { customerId: 客乙, userId: 总管理, kind: "deactivate", fromOwnerId: 渠运, toOwnerId: 销售C } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
});

beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_CROSS_REQ_CACHE;
  invalidateSettingsCache();
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 看客户名 = (id: string) => 作为(id, async () => (await prisma.customer.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name));
const 看项目名 = (id: string) => 作为(id, async () => (await prisma.project.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name));
const 搜号 = (id: string, 号: string) => 作为(id, async () => (await prisma.customer.findMany({ where: { contacts: { some: { phone: { contains: 号 } } } }, select: { name: true } })).map((c) => c.name));
const 行 = async (id: string) => 带已加入((await raw.project.findUniqueOrThrow({ where: { id }, select: 权限项目选 })) as never) as never as Parameters<typeof 能看项目>[1];
const 接任数 = () => raw.entPostHandover.count();

describe("T-0565② 岗位接任：纯函数", () => {
  it("接任表：多级链往回找全部前任；自己接自己的丢掉；有环也不死循环", () => {
    const 表 = 建接任表([{ fromUserId: "a", toUserId: "b" }, { fromUserId: "b", toUserId: "c" }, { fromUserId: "z", toUserId: "c" }, { fromUserId: "q", toUserId: "q" }]);
    expect([...前任们of(表, "c")].sort()).toEqual(["a", "b", "z"]);
    expect([...前任们of(表, "b")]).toEqual(["a"]);
    expect([...前任们of(表, "a")]).toEqual([]);
    expect([...前任们of(表, "q")]).toEqual([]);
    const 环 = 建接任表([{ fromUserId: "a", toUserId: "b" }, { fromUserId: "b", toUserId: "a" }]);
    expect([...前任们of(环, "a")]).toEqual(["b"]);
  });
  it("登记检查：不许自己接自己、不许成环", () => {
    const 表 = 建接任表([{ fromUserId: "a", toUserId: "b" }, { fromUserId: "b", toUserId: "c" }]);
    expect(接任问题(表, "a", "a")).toMatch(/不能是同一个人/);
    expect(接任问题(表, "c", "a")).toMatch(/绕成一圈/); // a→b→c 已有，c→a 成环
    expect(接任问题(表, "b", "a")).toMatch(/绕成一圈/);
    expect(接任问题(表, "a", "c")).toBeNull(); // 隔级补登记不成环
    expect(接任问题(表, "x", "a")).toBeNull();
  });
});

describe("T-0565② 登记前：接任者什么都看不到（接任不自动生效）", () => {
  it("接任者、接任者的上级、同级都看不到渠运建的客户 / 项目 / 号码", async () => {
    for (const id of [接任者, 接任上级, 同级]) {
      expect(await 搜号(id, 号甲), id).toEqual([]);
      expect((await 看客户名(id)).includes("客户甲"), id).toBe(false);
      expect((await 看项目名(id)).includes("P-甲"), id).toBe(false);
      expect(await 作为(id, () => 读市场停用建(id)), id).toEqual([]);
    }
  });
});

describe("T-0565② 做接任：只有能改组织架构的总管理能做", () => {
  it("销售、市场管理、勾了「不管设置」的总管理都被拒，库里没有登记也没改挂", async () => {
    for (const id of [普通销售, 接任者, 同级, 不管设置]) {
      const r = await 动作作为(id, () => 岗位接任(老岗, 接任者, true));
      expect(r.ok, id).toBe(false);
    }
    expect(await 接任数()).toBe(0);
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 渠运在 } })).managerId).toBe(老岗);
  });
  it("坏参数：自己接自己、接任者已停用、不存在的人，都不登记", async () => {
    expect((await 动作作为(总管理, () => 岗位接任(接任者, 接任者, false))).ok).toBe(false);
    expect((await 动作作为(总管理, () => 岗位接任(接任者, 别岗, false))).ok).toBe(false); // 别岗已停用
    expect((await 动作作为(总管理, () => 岗位接任("不存在的人", 接任者, false))).ok).toBe(false);
    expect(await 接任数()).toBe(0);
  });
});

describe("T-0565② 登记后：接任者只读看到原岗位人名下停用成员建的", () => {
  beforeAll(async () => {
    // 登记并一并改挂在职下属（同一事务）
    const r = await 动作作为(总管理, () => 岗位接任(老岗, 接任者, true));
    expect(r.ok).toBe(true);
    忘掉企业版范围();
  });

  it("改挂：渠运在 改挂到接任者名下、停用的渠运 不动；操作日志写了谁、从谁到谁、改挂几人", async () => {
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 渠运在 } })).managerId).toBe(接任者);
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 渠运 } })).managerId).toBe(老岗); // 停用者冻结，不碰
    const 行们 = await raw.entPostHandover.findMany();
    expect(行们.map((x) => [x.fromUserId, x.toUserId, x.operatorId])).toEqual([[老岗, 接任者, 总管理]]);
    const 日志 = await raw.auditLog.findFirstOrThrow({ where: { entity: "EntPostHandover" } });
    expect(日志.userId).toBe(总管理);
    expect(日志.summary).toContain("改挂在职下属 1 人");
    expect(JSON.parse(日志.detail!)).toMatchObject({ from: 老岗, to: 接任者, 改挂: [渠运在] });
  });

  it("接任者看得到：客户列表、号码搜、全局搜、项目列表、停用下属编号；交接走的和别岗的不在", async () => {
    expect(await 看客户名(接任者)).toContain("客户甲");
    expect(await 搜号(接任者, 号甲)).toEqual(["客户甲"]);
    expect(await 搜号(接任者, 号乙)).toEqual([]); // 离职交接走了
    expect(await 搜号(接任者, 号丙)).toEqual([]); // 别岗的停用下属
    expect((await 作为(接任者, () => 全局搜索(号甲))).客户.map((x) => x.name)).toContain("客户甲");
    expect((await 作为(接任者, () => 全局搜索(号乙))).客户.map((x) => x.name)).not.toContain("客户乙");
    expect(await 看项目名(接任者)).toContain("P-甲");
    expect(await 看项目名(接任者)).not.toContain("P-乙");
    expect(await 看项目名(接任者)).not.toContain("P-丙");
    expect(await 作为(接任者, () => 读市场停用建(接任者))).toEqual([渠运]);
    // 改挂过来的在职下属建的，原本就按下级看得到
    expect(await 搜号(接任者, 号丁)).toEqual(["客户丁"]);
  });

  it("项目详情：按编号读得到 P-甲、读不到交接走的 P-乙；判定函数同口径（带交接痕）", async () => {
    expect(await 作为(接任者, async () => (await prisma.project.findUnique({ where: { id: P甲 }, select: { id: true } }))?.id)).toBe(P甲);
    expect(await 作为(接任者, async () => (await prisma.project.findUnique({ where: { id: P乙 }, select: { id: true } }))?.id)).toBeUndefined();
    const org = await 读组织();
    expect(能看项目({ id: 接任者 }, { ...(await 行(P甲)), 离职交接自: [] }, org)).toBe(true);
    expect(能看项目({ id: 接任者 }, { ...(await 行(P乙)), 离职交接自: [渠运] }, org)).toBe(false);
    expect(能看项目({ id: 接任者 }, { ...(await 行(P丙)), 离职交接自: [] }, org)).toBe(false);
  });

  it("接任者的上级、同级、别的市场管理、销售都不因此多看（不加任何向上关系）", async () => {
    for (const id of [接任上级, 同级, 别岗, 普通销售, 销售C]) {
      expect(await 搜号(id, 号甲), id).toEqual([]);
      expect((await 看客户名(id)).includes("客户甲"), id).toBe(false);
      expect((await 看项目名(id)).includes("P-甲"), id).toBe(false);
      expect(await 作为(id, () => 读市场停用建(id)), id).toEqual([]);
    }
    const org = await 读组织();
    expect(能看项目({ id: 接任上级 }, { ...(await 行(P甲)), 离职交接自: [] }, org)).toBe(false);
    expect(能看项目({ id: 同级 }, { ...(await 行(P甲)), 离职交接自: [] }, org)).toBe(false);
  });

  it("原岗位人本来就是上级的那条不动：接任者不顺带看到别人的、也不看原岗位人在职时才有的东西", async () => {
    expect(await 搜号(接任者, 号丙)).toEqual([]);
    const org = await 读组织();
    expect(org.接任来源?.get(接任者)).toEqual(new Set([老岗]));
    expect(org.接任来源?.has(接任上级)).toBeFalsy();
  });

  it("只读：接任者改不了这些客户、编辑不了项目；遮金额的范围同步放大（只多遮不多露）", async () => {
    expect((await 作为(接任者, () => patchCustomer(客甲, "major", "新"))).ok).toBe(false);
    const org = await 读组织();
    expect(能编辑项目({ id: 接任者 }, { ownerId: 销售A, creatorId: 渠运 }, org)).toBe(false);
    expect(遮金额的下级们(org, 接任者).has(渠运)).toBe(true);
    expect(遮金额的下级们(org, 同级).has(渠运)).toBe(false);
  });

  it("再登记同一对：没有要改挂的就提示已登记、不重复写", async () => {
    const r = await 动作作为(总管理, () => 岗位接任(老岗, 接任者, false));
    expect(r.ok).toBe(false);
    expect(await 接任数()).toBe(1);
  });

  it("多级链：二级接任者接任「接任者」后，也看得到老岗的停用下属；接任者本人照旧", async () => {
    expect((await 动作作为(总管理, () => 岗位接任(接任者, 二级接任, false))).ok).toBe(true);
    忘掉企业版范围();
    expect(await 搜号(二级接任, 号甲)).toEqual(["客户甲"]);
    expect(await 看项目名(二级接任)).toContain("P-甲");
    expect(await 作为(二级接任, () => 读市场停用建(二级接任))).toEqual([渠运]);
    expect(await 搜号(接任者, 号甲)).toEqual(["客户甲"]);
    // 反过来绕回去被拒
    expect((await 动作作为(总管理, () => 岗位接任(二级接任, 接任者, false))).ok).toBe(false);
    expect((await 动作作为(总管理, () => 岗位接任(二级接任, 老岗, false))).ok).toBe(false);
    expect(await 接任数()).toBe(2);
  });
});
