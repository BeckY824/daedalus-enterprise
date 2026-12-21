/**
 * T-0674（T-0565② 跟进）：登记前列出将进快照的人名让总管理确认；快照里的人重新启用再停用仍可见（上级没变）、换了上级就不再可见；
 * 确认名单和登记那一刻不一致就不写。边界量：停用下级 0 / 1 / 多人（含超过 SQL 每段 500 的 501 人）、多级接任链各环快照 0 / 1 / 多。
 */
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0674-"));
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
import { 岗位接任, 读接任快照预览 } from "@/app/(app)/settings/post-handover-actions";
import { 读市场停用建 } from "@/lib/enterprise/market-view-db";

const 甲 = "t674_a"; const 乙 = "t674_b"; const 丙 = "t674_c"; const 丁 = "t674_d";
const 下 = (n: number) => `t674_s${n}`;
const 总管理 = "t674_dir"; const 普通销售 = "t674_xs"; const 销售 = "t674_sa";
const 号 = (n: number) => `1380067${String(n).padStart(4, "0")}`;

const 动作作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return fn(); };
const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; return 以谁的身份(id, fn); };
const 搜号 = (id: string, n: number) => 作为(id, async () => (await prisma.customer.findMany({ where: { contacts: { some: { phone: { contains: 号(n) } } } }, select: { name: true } })).map((c) => c.name));
const 设启用 = async (id: string, active: boolean) => { await raw.user.update({ where: { id }, data: { active } }); 忘掉企业版范围(); };
const 建客 = async (n: number, creator: string) =>
  raw.customer.create({ data: { name: `客户${n}`, phone: "", salesOwnerId: 销售, creator: { create: { userId: creator } }, contacts: { create: { name: `联系${n}`, phone: 号(n), isPrimary: true } } } });
const 预览名 = async (from: string) => { const r = await 动作作为(总管理, () => 读接任快照预览(from)); return r.ok ? r.人们.map((x) => x.id).sort() : r.error; };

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
  const 人 = [甲, 乙, 丙, 丁, 总管理, 普通销售, 销售];
  for (const id of 人) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 甲, bizRole: "marketing_mgr" }, { userId: 乙, bizRole: "marketing_mgr" }, { userId: 丙, bizRole: "marketing_mgr" }, { userId: 丁, bizRole: "marketing_mgr" },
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

describe("登记前预览：停用下级 0 / 1 / 多人（含 501 人跨 SQL 分段）", () => {
  it("0 人：原岗位人名下没有已停用的直属下属 → 空名单；在职下属不进名单", async () => {
    await raw.user.create({ data: { id: 下(0), email: "s0@x.com", name: "在职下属", password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 下(0), bizRole: "channel_ops", managerId: 甲 } });
    expect(await 预览名(甲)).toEqual([]);
    expect(await 预览名(乙)).toEqual([]);
  });

  it("1 人：只列已停用的直属下属，带名字；别人的停用下属不混进来", async () => {
    await raw.user.create({ data: { id: 下(1), email: "s1@x.com", name: "停用渠运一", password: "x", role: "SALES", active: false } });
    await raw.entMember.create({ data: { userId: 下(1), bizRole: "channel_ops", managerId: 甲 } });
    await raw.user.create({ data: { id: 下(2), email: "s2@x.com", name: "停用渠运二", password: "x", role: "SALES", active: false } });
    await raw.entMember.create({ data: { userId: 下(2), bizRole: "channel_ops", managerId: 丁 } });
    忘掉企业版范围();
    const r = await 动作作为(总管理, () => 读接任快照预览(甲));
    expect(r).toEqual({ ok: true, 人们: [{ id: 下(1), name: "停用渠运一" }] });
    expect(await 预览名(丁)).toEqual([下(2)]);
  });

  it("多人：501 人（超过每段 500）全部在名单里，一个不少", async () => {
    const 数 = 501;
    const ids = Array.from({ length: 数 }, (_, i) => `t674_m${i}`);
    await raw.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@x.com`, name: `批${id}`, password: "x", role: "SALES", active: false })) });
    await raw.entMember.createMany({ data: ids.map((id) => ({ userId: id, bizRole: "channel_ops", managerId: 丙 })) });
    忘掉企业版范围();
    const r = await 动作作为(总管理, () => 读接任快照预览(丙));
    expect(r.ok && r.人们.length, `期望 ${数} 实际 ${r.ok ? r.人们.length : r.error}`).toBe(数);
    expect(new Set(r.ok ? r.人们.map((x) => x.id) : []).size).toBe(数);
    // 清掉，免得后面的用例被它拖慢
    await raw.entMember.deleteMany({ where: { userId: { in: ids } } });
    await raw.user.deleteMany({ where: { id: { in: ids } } });
    忘掉企业版范围();
    expect(await 预览名(丙)).toEqual([]);
  });

  it("只有总管理能预览；没选原岗位人报错", async () => {
    expect((await 动作作为(普通销售, () => 读接任快照预览(甲))).ok).toBe(false);
    expect((await 动作作为(总管理, () => 读接任快照预览(""))).ok).toBe(false);
  });
});

describe("确认名单和登记那一刻不一致就不写", () => {
  it("名单对得上 → 登记成功；对不上（点开后又有人停用）→ 拒绝、没写；没带名单 → 照旧（老入口）", async () => {
    const 确认 = (await 预览名(甲)) as string[];
    expect(确认).toEqual([下(1)]);
    // 点开弹窗后，又有一位甲的下属停用
    await raw.user.create({ data: { id: 下(3), email: "s3@x.com", name: "后停用", password: "x", role: "SALES", active: false } });
    await raw.entMember.create({ data: { userId: 下(3), bizRole: "channel_ops", managerId: 甲 } });
    忘掉企业版范围();
    const 拒 = await 动作作为(总管理, () => 岗位接任(甲, 乙, false, 确认));
    expect(拒.ok).toBe(false);
    expect(!拒.ok && 拒.error).toMatch(/有变化/);
    expect(await raw.entPostHandover.count()).toBe(0);
    const 新确认 = (await 预览名(甲)) as string[];
    expect(新确认).toEqual([下(1), 下(3)]);
    expect((await 动作作为(总管理, () => 岗位接任(甲, 乙, false, 新确认))).ok).toBe(true);
    const 行 = await raw.entPostHandover.findFirstOrThrow({ where: { fromUserId: 甲, toUserId: 乙 } });
    expect(JSON.parse(行.snapshot ?? "[]")).toEqual([下(1), 下(3)]);
    // 空名单也能确认：原岗位人没有已停用下属时登记成功、快照为空
    expect(await 预览名(丁)).toEqual([下(2)]);
    expect((await 动作作为(总管理, () => 岗位接任(丙, 销售, false, []))).ok).toBe(true);
    expect(JSON.parse((await raw.entPostHandover.findFirstOrThrow({ where: { fromUserId: 丙 } })).snapshot ?? "x")).toEqual([]);
    // 老入口不带名单：不核对
    expect((await 动作作为(总管理, () => 岗位接任(丁, 销售, false))).ok).toBe(true);
    await raw.entPostHandover.deleteMany({ where: { fromUserId: { in: [丙, 丁] } } });
  });
});

describe("快照里的人重新启用再停用仍可见（上级没变）；换了上级就不再", () => {
  beforeAll(async () => {
    await 建客(1, 下(1));
    await 建客(3, 下(3));
  });
  it("登记后：快照里的 下1 看得到；重新启用后不再经接任看到；再停用又看得到", async () => {
    忘掉企业版范围();
    expect(await 搜号(乙, 1)).toEqual(["客户1"]);
    expect(await 搜号(乙, 3)).toEqual(["客户3"]);
    await 设启用(下(1), true);
    expect(await 搜号(乙, 1), "重新启用后他是甲的在职下属，乙不是甲的上级").toEqual([]);
    expect(await 搜号(甲, 1)).toEqual(["客户1"]); // 甲自己的在职下属建的，本来就看得到
    await 设启用(下(1), false);
    expect(await 搜号(乙, 1), "再停用，上级没变，快照里还有他").toEqual(["客户1"]);
    expect((await 作为(乙, () => 读市场停用建(乙))).sort()).toEqual([下(1), 下(3)]);
  });
  it("重新启用后换到别的上级（丁）再停用：接任者乙看不到，丁（自己的停用直属下属）看得到", async () => {
    await 设启用(下(1), true);
    await raw.entMember.update({ where: { userId: 下(1) }, data: { managerId: 丁 } });
    await 设启用(下(1), false);
    expect(await 搜号(乙, 1)).toEqual([]);
    expect(await 搜号(丁, 1)).toEqual(["客户1"]);
    expect(await 搜号(乙, 3)).toEqual(["客户3"]);
  });
});

describe("多级接任链各环快照 0 / 1 / 多：丙 看 乙 + 甲 各环快照的并集", () => {
  it("乙→丙：乙自己名下现有已停用直属下属 0 人时，丙看到的 = 甲那环（下3，下1 已换上级）", async () => {
    expect(await 预览名(乙)).toEqual([]);
    expect((await 动作作为(总管理, () => 岗位接任(乙, 丙, false, []))).ok).toBe(true);
    忘掉企业版范围();
    expect((await 作为(丙, () => 读市场停用建(丙))).sort()).toEqual([下(3)]);
    expect(await 搜号(丙, 3)).toEqual(["客户3"]);
    expect(await 搜号(丙, 1)).toEqual([]);
  });
});
