/**
 * T-0565② 审后修复第 1 轮（岗位接任）：
 *  R1 成环检查在全员在职的组织里也要拦（接任表不能只靠 读组织 的条件读）；
 *  R2 可见只认「登记当时已停用」的直属下属快照，原岗位人调岗后新岗位下、登记之后才停用的人接任者看不到；多级链取各环快照并集；
 *  R3 只改挂不新登记时操作日志 entityId 不为空，被改挂的人逐人写 EntMember 日志；
 *  已登记列表与撤销（撤销写日志、可见即时收回、只总管理）；接任者不是市场管理时给提示、仍可登记。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0565fix-"));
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
import { 岗位接任, 读岗位接任们, 撤销岗位接任 } from "@/app/(app)/settings/post-handover-actions";
import { 读市场停用建 } from "@/lib/enterprise/market-view-db";

const 甲 = "t565f_a"; const 乙 = "t565f_b"; const 丙 = "t565f_c"; const 丁 = "t565f_d";
const 下一 = "t565f_s1"; // 甲的直属下属，登记时已停用
const 下二 = "t565f_s2"; // 甲的直属下属，登记时在职、登记之后才停用
const 下三 = "t565f_s3"; // 乙的直属下属，登记 乙→丙 时已停用
const 总管理 = "t565f_dir"; const 普通销售 = "t565f_xs"; const 销售 = "t565f_sa";
const 号一 = "13800002001"; const 号二 = "13800002002"; const 号三 = "13800002003";

const 动作作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return fn(); };
const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return 以谁的身份(id, fn); };
const 搜号 = (id: string, 号: string) => 作为(id, async () => (await prisma.customer.findMany({ where: { contacts: { some: { phone: { contains: 号 } } } }, select: { name: true } })).map((c) => c.name));
const 停用 = async (id: string) => { await raw.user.update({ where: { id }, data: { active: false } }); 忘掉企业版范围(); };
const 接任数 = () => raw.entPostHandover.count();

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_CROSS_REQ_CACHE = "0";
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
  // 阶段一：全员在职（接任表不会被 读组织 读出来），且都不是市场管理也没有停用的人
  for (const id of [甲, 乙, 丙, 丁, 下一, 下二, 下三, 总管理, 普通销售, 销售]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  }
  await raw.entMember.createMany({
    data: [
      { userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }, { userId: 丙, bizRole: "sales" }, { userId: 丁, bizRole: "sales" },
      { userId: 下一, bizRole: "channel_ops", managerId: 甲 }, { userId: 下二, bizRole: "channel_ops", managerId: 甲 }, { userId: 下三, bizRole: "channel_ops", managerId: 乙 },
      { userId: 总管理, bizRole: "director" }, { userId: 普通销售, bizRole: "sales" }, { userId: 销售, bizRole: "sales" },
    ],
  });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE; delete process.env.CRM_CROSS_REQ_CACHE;
  invalidateSettingsCache(); 忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("R1 全员在职的组织里，成环 / 自接也要拦", () => {
  it("先 甲→乙 再 乙→甲 必须被拒；甲→乙→丙 后 丙→甲 也被拒", async () => {
    expect((await 动作作为(总管理, () => 岗位接任(甲, 乙, false))).ok).toBe(true);
    const r = await 动作作为(总管理, () => 岗位接任(乙, 甲, false));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/绕成一圈/);
    expect(await 接任数()).toBe(1);
    expect((await 动作作为(总管理, () => 岗位接任(乙, 丙, false))).ok).toBe(true);
    expect((await 动作作为(总管理, () => 岗位接任(丙, 甲, false))).ok).toBe(false);
    expect((await 动作作为(总管理, () => 岗位接任(丙, 丙, false))).ok).toBe(false);
    expect(await 接任数()).toBe(2);
  });
});

describe("R3 只改挂不新登记：日志 entityId 不为空，被改挂的人逐人写成员日志", () => {
  it("已登记过的 甲→乙，再点一次只改挂", async () => {
    const 行 = await raw.entPostHandover.findFirstOrThrow({ where: { fromUserId: 甲, toUserId: 乙 } });
    const r = await 动作作为(总管理, () => 岗位接任(甲, 乙, true));
    expect(r.ok).toBe(true);
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 下二 } })).managerId).toBe(乙);
    expect(await 接任数()).toBe(2); // 没新登记
    const 日志们 = await raw.auditLog.findMany({ where: { entity: "EntPostHandover" } });
    const 改挂日志 = 日志们.find((x) => JSON.parse(x.detail ?? "{}").新登记 === false)!;
    expect(改挂日志.entityId).toBe(行.id);
    const 成员日志 = await raw.auditLog.findMany({ where: { entity: "EntMember", entityId: { in: [下一, 下二, 下三] } } });
    expect(成员日志.map((x) => x.entityId).sort()).toEqual([下一, 下二].sort());
    expect(成员日志[0].summary).toContain("岗位接任");
  });
});

// M-权限-11：接任者可见范围（只读；看不到上级的数据）
describe("R2 可见只认登记时已停用的直属下属（快照）", () => {
  let 客一: string; let 客二: string; let 客三: string;
  const 建客 = async (name: string, phone: string, creator: string) =>
    (await raw.customer.create({ data: { name, phone: "", salesOwnerId: 销售, creator: { create: { userId: creator } }, contacts: { create: { name: `${name}联系人`, phone, isPrimary: true } } } })).id;
  beforeAll(async () => {
    // 回到干净状态：清接任，改成「甲 是市场管理，乙 / 丙 / 丁 是市场管理」
    await raw.entPostHandover.deleteMany();
    await raw.entMember.updateMany({ where: { userId: { in: [下一, 下二] } }, data: { managerId: 甲 } });
    await raw.entMember.updateMany({ where: { userId: { in: [甲, 乙, 丙, 丁] } }, data: { bizRole: "marketing_mgr" } });
    客一 = await 建客("客户一", 号一, 下一);
    客二 = await 建客("客户二", 号二, 下二);
    客三 = await 建客("客户三", 号三, 下三);
    void 客一; void 客二; void 客三;
    await 停用(下一); await 停用(下三); // 登记时：下一（甲的）、下三（乙的）已停用；下二还在职
  });

  it("登记前看不到", async () => {
    expect(await 搜号(乙, 号一)).toEqual([]);
  });

  it("登记后：登记时已停用的看得到；原岗位人新岗位下、登记之后才停用的看不到（甲 → 乙）", async () => {
    expect((await 动作作为(总管理, () => 岗位接任(甲, 乙, false))).ok).toBe(true);
    忘掉企业版范围();
    expect(await 搜号(乙, 号一)).toEqual(["客户一"]);
    expect((await 作为(乙, () => 读市场停用建(乙))).sort()).toEqual([下一, 下三].sort()); // 下三 = 乙自己的停用直属下属
    await 停用(下二); // 登记之后才停用，甲还是他的上级
    expect(await 搜号(乙, 号二)).toEqual([]);
    expect((await 作为(乙, () => 读市场停用建(乙))).sort()).toEqual([下一, 下三].sort());
    // 甲本人（若在职）照旧看得到自己的停用下属：规则 ① 不受快照影响
    expect((await 作为(甲, () => 读市场停用建(甲))).sort()).toEqual([下一, 下二].sort());
  });

  it("多级链：乙→丙 后丙看 甲 的快照 ∪ 乙 的快照（下一、下三），看不到下二", async () => {
    expect((await 动作作为(总管理, () => 岗位接任(乙, 丙, false))).ok).toBe(true);
    忘掉企业版范围();
    expect((await 作为(丙, () => 读市场停用建(丙))).sort()).toEqual([下一, 下三].sort());
    expect(await 搜号(丙, 号二)).toEqual([]);
    expect(await 搜号(丙, 号三)).toEqual(["客户三"]);
    // 乙自己：甲的快照（下一）+ 自己直属（下三）
    expect((await 作为(乙, () => 读市场停用建(乙))).sort()).toEqual([下一, 下三].sort());
  });

  it("丁没接任过，什么都看不到", async () => {
    expect(await 作为(丁, () => 读市场停用建(丁))).toEqual([]);
  });
});

describe("已登记列表与撤销", () => {
  it("只总管理能读 / 撤；列表有 谁→谁、时间、操作人；撤销写日志、可见即时收回", async () => {
    expect((await 动作作为(普通销售, () => 读岗位接任们())).ok).toBe(false);
    const 列 = await 动作作为(总管理, () => 读岗位接任们());
    expect(列.ok).toBe(true);
    const 行们 = 列.ok ? 列.行们 : [];
    expect(行们.length).toBe(2);
    expect(行们[0]).toMatchObject({ 原: expect.any(String), 接: expect.any(String), 操作人: 总管理 });
    const 乙丙 = 行们.find((x) => x.原 === 乙 && x.接 === 丙)!;
    expect((await 动作作为(普通销售, () => 撤销岗位接任(乙丙.id))).ok).toBe(false);
    expect(await 接任数()).toBe(2);
    expect((await 动作作为(总管理, () => 撤销岗位接任(乙丙.id))).ok).toBe(true);
    忘掉企业版范围();
    expect(await 作为(丙, () => 读市场停用建(丙))).toEqual([]);
    expect(await 接任数()).toBe(1);
    const 日志 = await raw.auditLog.findFirstOrThrow({ where: { entity: "EntPostHandover", entityId: 乙丙.id, summary: { contains: "撤销" } } });
    expect(日志.userId).toBe(总管理);
    expect((await 动作作为(总管理, () => 撤销岗位接任(乙丙.id))).ok).toBe(false); // 已经没了
  });
});

describe("接任者不是市场管理：仍可登记，返回提示", () => {
  it("提示「对方不是市场管理」", async () => {
    const r = await 动作作为(总管理, () => 岗位接任(丁, 销售, false));
    expect(r.ok).toBe(true);
    expect(r.ok && r.提示).toMatch(/不是市场管理/);
  });
});
