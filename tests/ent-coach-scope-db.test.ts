/**
 * 6.3 教练范围收窄：数据层（限定钩子）+ 设置动作。拷出来的一份库、显式单连接。
 * 纯教练 / 兼销售的教练 / 系统管理员各一遍：列表、计数不漏、直链（findUnique）、搜索、联系人、公海、自己入组、切换视图（按被看的人算）、
 * 开关关 = 看全部、空名单 = 看全部、被设的人变了立刻生效、设置动作的权限与审计、AI 汇总（数字只算范围内）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-scope-"));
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

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 设教练范围开关, 设教练范围名单 } from "@/app/(app)/settings/coach-scope-actions";

const 人 = { 老板: "cs_boss", 纯教练: "cs_coach", 兼销管: "cs_cm", 甲: "cs_a", 乙: "cs_b", 丙: "cs_c", 停用: "cs_old" } as const;
type 谁 = keyof typeof 人;
const 当 = (r: 谁) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: r === "纯教练" ? "ADMIN" : "SALES" }; return 登录.user; };
const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
const 设名单 = (m: Record<string, string[]>) => 存(教练范围名单key, Object.fromEntries(Object.entries(m).map(([k, v]) => [人[k as 谁], v.map((x) => 人[x as 谁])])));
const 看客户 = async (r: 谁) => (await 以谁的身份(人[r], () => prisma.customer.findMany({ select: { name: true } }))).map((c) => c.name).sort();
const 看项目 = async (r: 谁) => (await 以谁的身份(人[r], () => prisma.project.findMany({ select: { name: true } }))).map((c) => c.name).sort();
const 全部客户 = ["丙客户", "乙客户", "停用客户", "公海客户", "甲客户"].sort();
let 甲客户id: string;
let 丙客户id: string;
let 甲项目id: string;

async function 建() {
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "纯教练" ? "ADMIN" : "SALES", active: 名 !== "停用" } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.纯教练, bizRole: "coach" },
      { userId: 人.兼销管, bizRole: "coach,sales_mgr" },
      { userId: 人.甲, bizRole: "sales", managerId: 人.兼销管 },
      { userId: 人.乙, bizRole: "sales" },
      { userId: 人.丙, bizRole: "sales" },
      { userId: 人.停用, bizRole: "sales" },
    ],
  });
  const 建客户 = async (属: 谁 | null, 名: string) => {
    const c = await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 人[属 ?? "老板"], contacts: { create: { name: `${名}联系人`, phone: "", isPrimary: true } } } });
    if (!属) await raw.customerPool.create({ data: { customerId: c.id, at: new Date(0) } });
    return c.id;
  };
  甲客户id = await 建客户("甲", "甲客户");
  await 建客户("乙", "乙客户");
  丙客户id = await 建客户("丙", "丙客户");
  await 建客户("停用", "停用客户");
  await 建客户(null, "公海客户");
  for (const [属, 客户id, 名] of [["甲", 甲客户id, "甲项目"], ["丙", 丙客户id, "丙项目"]] as const) {
    const p = await raw.project.create({ data: { name: 名, customerId: 客户id, ownerId: 人[属], creatorId: 人[属], phase: "线索", node: "线索验证" } });
    if (属 === "甲") 甲项目id = p.id;
  }
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("开关关 / 空名单 = 现状（教练看全部）", () => {
  it("没开开关：设了名单也看全部；开了开关但名单空：看全部", async () => {
    await 设名单({ 纯教练: ["甲"] });
    expect(await 看客户("纯教练")).toEqual(全部客户);
    await 存(教练范围开关key, true);
    await 存(教练范围名单key, {});
    expect(await 看客户("纯教练")).toEqual(全部客户);
    expect(await 看项目("纯教练")).toEqual(["丙项目", "甲项目"]);
  });
});

describe("纯教练：名单内外、公海、计数、直链、搜索、联系人、停用的人", () => {
  beforeEach(async () => { await 存(教练范围开关key, true); await 设名单({ 纯教练: ["甲", "停用"] }); });
  it("列表只剩名单里的人负责的 + 公海；项目同；计数和列表一致不漏", async () => {
    expect(await 看客户("纯教练")).toEqual(["停用客户", "公海客户", "甲客户"].sort());
    expect(await 看项目("纯教练")).toEqual(["甲项目"]);
    expect(await 以谁的身份(人.纯教练, () => prisma.customer.count())).toBe(3);
    expect(await 以谁的身份(人.纯教练, () => prisma.project.count())).toBe(1);
  });
  it("直链：名单外的客户 / 项目 findUnique 取不到；名单内的取得到；详情判定 能看项目 同口径", async () => {
    expect(await 以谁的身份(人.纯教练, () => prisma.customer.findUnique({ where: { id: 丙客户id } }))).toBeNull();
    expect(await 以谁的身份(人.纯教练, () => prisma.customer.findUnique({ where: { id: 甲客户id } }))).not.toBeNull();
    const 丙项目 = await raw.project.findFirstOrThrow({ where: { name: "丙项目" }, select: { id: true, ...权限项目选 } });
    const 甲项目 = await raw.project.findFirstOrThrow({ where: { name: "甲项目" }, select: { id: true, ...权限项目选 } });
    const org = await 读组织();
    expect(能看项目(当("纯教练"), 带已加入(丙项目), org)).toBe(false);
    expect(能看项目(当("纯教练"), 带已加入(甲项目), org)).toBe(true);
  });
  it("搜索和联系人也只剩范围内", async () => {
    const 搜 = await 以谁的身份(人.纯教练, () => prisma.customer.findMany({ where: { name: { contains: "客户" } }, select: { name: true } }));
    expect(搜.map((c) => c.name).sort()).toEqual(["停用客户", "公海客户", "甲客户"].sort());
    const 联 = await 以谁的身份(人.纯教练, () => prisma.contact.findMany({ select: { name: true } }));
    expect(联.map((c) => c.name)).not.toContain("丙客户联系人");
    expect(联.map((c) => c.name)).toContain("甲客户联系人");
  });
  it("写照旧全拦（只读）", async () => {
    await expect(以谁的身份(人.纯教练, () => prisma.customer.update({ where: { id: 甲客户id }, data: { name: "改名" } }))).rejects.toThrow();
  });
  it("被设的人变了立刻生效：加丙就看到，去掉甲就看不到；换负责人跟着新负责人", async () => {
    await 设名单({ 纯教练: ["甲", "丙"] });
    expect(await 看客户("纯教练")).toContain("丙客户");
    await 设名单({ 纯教练: ["丙"] });
    expect(await 看客户("纯教练")).not.toContain("甲客户");
    await raw.customer.update({ where: { id: 甲客户id }, data: { salesOwnerId: 人.丙 } });
    忘掉企业版范围();
    expect(await 看客户("纯教练")).toContain("甲客户");
  });
  it("自己入组的项目挂着的客户照组员看（只读）", async () => {
    await 设名单({ 纯教练: ["乙"] });
    expect(await 看客户("纯教练")).not.toContain("甲客户");
    await raw.projectMember.create({ data: { projectId: 甲项目id, userId: 人.纯教练, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    expect(await 看客户("纯教练")).toContain("甲客户");
  });
  it("切换视图：总管理切到这位教练看，按教练的范围算（以谁的身份 = 同一入口）", async () => {
    expect(await 看客户("纯教练")).not.toContain("丙客户");
    expect(await 看客户("老板")).toEqual(全部客户);
  });
});

describe("兼销售管理的教练：并集", () => {
  it("下属 + 名单里的人 + 公海；别人的看不到", async () => {
    await 存(教练范围开关key, true);
    await 设名单({ 兼销管: ["乙"] });
    expect(await 看客户("兼销管")).toEqual(["乙客户", "公海客户", "甲客户"].sort());
    expect(await 看客户("兼销管")).not.toContain("丙客户");
    expect(await 看客户("兼销管")).not.toContain("停用客户");
  });
  it("开关关：回到现状（所有人 + 停用的）", async () => {
    await 设名单({ 兼销管: ["乙"] });
    expect(await 看客户("兼销管")).toEqual(全部客户);
  });
});

describe("设置动作：只有系统管理员能改，改了写审计并立刻生效", () => {
  it("非系统管理员拒绝；系统管理员能开关、设名单；不是教练的不能设；设不在组织里的人拒绝", async () => {
    当("甲");
    expect(await 设教练范围开关(true)).toEqual({ ok: false, error: "只有系统管理员能改教练的范围" });
    expect(await 设教练范围名单(人.纯教练, [人.甲])).toMatchObject({ ok: false });
    当("老板");
    expect(await 设教练范围开关(true)).toEqual({ ok: true });
    expect(await 设教练范围名单(人.甲, [人.乙])).toMatchObject({ ok: false, error: "这位成员不是销售教练" });
    expect(await 设教练范围名单(人.纯教练, ["不存在"])).toMatchObject({ ok: false });
    expect(await 设教练范围名单(人.纯教练, [人.甲])).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(["公海客户", "甲客户"].sort());
    const 审 = await raw.auditLog.findMany({ where: { entity: "Setting" }, select: { summary: true } });
    expect(审.some((a) => a.summary.includes("打开销售教练范围收窄"))).toBe(true);
    expect(审.some((a) => a.summary.includes("带的人") && a.summary.includes("加：甲"))).toBe(true);
    // 清空名单 = 这位教练不再收窄
    expect(await 设教练范围名单(人.纯教练, [])).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(全部客户);
    // 再关掉开关
    expect(await 设教练范围名单(人.纯教练, [人.甲])).toEqual({ ok: true });
    expect(await 设教练范围开关(false)).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(全部客户);
  });
  it("停用的人已在名单里的可以留着（再存一次不报错）", async () => {
    当("老板");
    await 存(教练范围开关key, true);
    expect(await 设教练范围名单(人.纯教练, [人.停用])).toMatchObject({ ok: false }); // 不在名单里的停用的人不能新设
    await 设名单({ 纯教练: ["停用"] });
    expect(await 设教练范围名单(人.纯教练, [人.停用, 人.甲])).toEqual({ ok: true });
  });
});

describe("系统管理员不受影响", () => {
  it("开着开关、给别人设了名单，系统管理员仍看全部", async () => {
    await 存(教练范围开关key, true);
    await 设名单({ 纯教练: ["甲"] });
    expect(await 看客户("老板")).toEqual(全部客户);
  });
});
