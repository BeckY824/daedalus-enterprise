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
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 教练范围开关key, 教练范围名单key } from "@/lib/biz-core/coach-scope";
import { 读组织 } from "@/lib/biz-core/org";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";
import { 设教练范围开关, 设教练范围名单 } from "@/app/(app)/settings/coach-scope-actions";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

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

describe("开关关 = 现状（教练看全部）；开关开着名单空 = 只剩公海（E-1220）", () => {
  it("没开开关：设了名单也看全部", async () => {
    await 设名单({ 纯教练: ["甲"] });
    expect(await 看客户("纯教练")).toEqual(全部客户);
  });
  it("开了开关但没设人：纯教练只见公海、项目一个都看不到；兼销管只见原范围（自己 + 下属 + 公海）", async () => {
    await 存(教练范围开关key, true);
    await 存(教练范围名单key, {});
    expect(await 看客户("纯教练")).toEqual(["公海客户"]);
    expect(await 看项目("纯教练")).toEqual([]);
    expect(await 以谁的身份(人.纯教练, () => prisma.customer.count())).toBe(1);
    expect(await 看客户("兼销管")).toEqual(["公海客户", "甲客户"].sort());
    expect(await 看客户("老板")).toEqual(全部客户);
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
    // 清空名单 = 这位教练看不到任何人的（E-1220），只剩公海
    expect(await 设教练范围名单(人.纯教练, [])).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(["公海客户"]);
    // 再关掉开关
    expect(await 设教练范围名单(人.纯教练, [人.甲])).toEqual({ ok: true });
    expect(await 设教练范围开关(false)).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(全部客户);
  });
  it("停用的人已在名单里的可以留着（再存一次不报错）", async () => {
    当("老板");
    await 存(教练范围开关key, true);
    // E-1220：要看已停用的人就把他设进名单（停用账号可新设；不存在的账号、占位账号仍拒）
    expect(await 设教练范围名单(人.纯教练, [人.停用])).toEqual({ ok: true });
    expect(await 看客户("纯教练")).toEqual(["公海客户", "停用客户"].sort());
    expect(await 设教练范围名单(人.纯教练, ["不存在的人"])).toMatchObject({ ok: false });
    await 存(教练范围名单key, {});
    await 设名单({ 纯教练: ["停用"] });
    expect(await 设教练范围名单(人.纯教练, [人.停用, 人.甲])).toEqual({ ok: true });
  });
});

describe("设名单：新加的人要有销售角色（T-0450）", () => {
  it("没有销售角色的人新加被拒并写明；销售管理、销售可加；原来就在的可留；部门项不受限", async () => {
    当("老板");
    await 存(教练范围开关key, true);
    expect(await 设教练范围名单(人.纯教练, [人.老板])).toEqual({ ok: false, error: "只能选有销售角色的人，这位没有销售角色" });
    expect(await 设教练范围名单(人.纯教练, [人.兼销管, 人.甲])).toEqual({ ok: true });
    await 设名单({ 纯教练: ["老板"] });
    expect(await 设教练范围名单(人.纯教练, [人.老板, 人.甲])).toEqual({ ok: true });
    expect(await 设教练范围名单(人.纯教练, [人.甲])).toEqual({ ok: true });
  });
  it("已停用的人：停用前有销售角色可新加，没有的拒绝", async () => {
    当("老板");
    await 存(教练范围开关key, true);
    await raw.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    expect(await 设教练范围名单(人.纯教练, [人.乙])).toMatchObject({ ok: false });
    expect(await 设教练范围名单(人.纯教练, [人.停用])).toEqual({ ok: true });
  });
  it("已停用又没有成员行或角色是空的：可以新加（152）", async () => {
    当("老板");
    await 存(教练范围开关key, true);
    await raw.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await raw.entMember.update({ where: { userId: 人.乙 }, data: { bizRole: "" } });
    忘掉企业版范围();
    expect(await 设教练范围名单(人.纯教练, [人.乙])).toEqual({ ok: true });
    await raw.entMember.delete({ where: { userId: 人.乙 } });
    忘掉企业版范围();
    expect(await 设教练范围名单(人.纯教练, [人.乙])).toEqual({ ok: true });
  });
});

describe("待办 / 计划 / 卡点：教练那部分不单独放开（E-1220 审后修）", () => {
  beforeEach(async () => { await 存(教练范围开关key, true); await 设名单({ 纯教练: ["甲"] }); });
  const 建事项 = async () => {
    const 项目甲 = 甲项目id;
    const 项目丙在甲客户 = (await raw.project.create({ data: { name: "丙在甲客户", customerId: 甲客户id, ownerId: 人.丙, creatorId: 人.丙, phase: "线索", node: "线索验证" } })).id;
    const 项目甲在丙客户 = (await raw.project.create({ data: { name: "甲在丙客户", customerId: 丙客户id, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } })).id;
    const 待办 = (title: string, customerId: string, ownerId: string) => raw.task.create({ data: { title, customerId, ownerId } });
    await 待办("甲在甲客户", 甲客户id, 人.甲);
    await 待办("丙在甲客户", 甲客户id, 人.丙);
    await 待办("甲在丙客户", 丙客户id, 人.甲);
    await 待办("丙在丙客户", 丙客户id, 人.丙);
    const 卡 = (code: string, projectId: string, customerId: string) => raw.entBlocker.create({ data: { code, projectId, customerId, phase: "线索", type: "t", impact: "i", obstacle: "o", description: "d", dueDays: 1, dueAt: new Date(0), creatorId: 人.丙 } });
    await 卡("卡-甲", 项目甲, 甲客户id);
    await 卡("卡-丙在甲客户", 项目丙在甲客户, 甲客户id);
    await 卡("卡-甲在丙客户", 项目甲在丙客户, 丙客户id);
    await 卡("卡-丙", (await raw.project.findFirstOrThrow({ where: { name: "丙项目" } })).id, 丙客户id);
    忘掉企业版范围();
  };
  it("待办只按客户判：甲负责的待办在丙的客户上看不到；丙的待办在甲的客户上看得到", async () => {
    await 建事项();
    const 名 = (await 以谁的身份(人.纯教练, () => prisma.task.findMany({ select: { title: true } }))).map((t) => t.title).sort();
    expect(名).toEqual(["甲在甲客户", "丙在甲客户"].sort());
  });
  it("卡点只按项目负责人判：负责人在名单里的项目上的看得到；客户在名单里、项目负责人不在的看不到", async () => {
    await 建事项();
    const 码 = (await 以谁的身份(人.纯教练, () => prisma.entBlocker.findMany({ select: { code: true } }))).map((t) => t.code).sort();
    expect(码).toEqual(["卡-甲", "卡-甲在丙客户"].sort());
  });
  it("兼销管教练：名单那部分同样不放开（下属甲的待办仍看得到，名单里乙的不单独放开）", async () => {
    await 设名单({ 兼销管: ["乙"] });
    await raw.task.create({ data: { title: "乙在丙客户", customerId: 丙客户id, ownerId: 人.乙 } });
    await raw.task.create({ data: { title: "甲在丙客户", customerId: 丙客户id, ownerId: 人.甲 } });
    忘掉企业版范围();
    const 名 = (await 以谁的身份(人.兼销管, () => prisma.task.findMany({ select: { title: true } }))).map((t) => t.title);
    expect(名).toContain("甲在丙客户");
    expect(名).not.toContain("乙在丙客户");
  });
});

describe("已结束项目按结束时的负责人（E-1220）", () => {
  beforeEach(async () => {
    await 存(教练范围开关key, true);
    // 甲结束的项目，之后随客户转给丙：closedAt 之后第一条转让留痕的原负责人是甲
    const p = await raw.project.create({ data: { name: "甲结束后转丙", customerId: 甲客户id, ownerId: 人.丙, creatorId: 人.甲, phase: "订单", node: "交付", result: "成功交付", closedAt: new Date(1000) } });
    await raw.projectNodeLog.create({ data: { projectId: p.id, userId: 人.老板, at: new Date(2000), kind: "transfer", fromOwnerId: 人.甲, toOwnerId: 人.丙, toPhase: "订单", toNode: "交付" } });
    忘掉企业版范围();
  });
  const 已结 = async (r: 谁) => (await 以谁的身份(人[r], () => prisma.project.findMany({ select: { name: true } }))).map((x) => x.name).includes("甲结束后转丙");
  const 详情看得到 = async (r: 谁) => {
    const row = await raw.project.findFirstOrThrow({ where: { name: "甲结束后转丙" }, select: { id: true, ...权限项目选 } });
    return 能看项目(当(r), 带已加入(row), await 读组织());
  };
  it("只带甲的看得到（列表、计数、详情同口径）；只带丙的看不到", async () => {
    await 设名单({ 纯教练: ["甲"] });
    expect(await 已结("纯教练")).toBe(true);
    expect(await 详情看得到("纯教练")).toBe(true);
    expect(await 以谁的身份(人.纯教练, () => prisma.project.count({ where: { name: "甲结束后转丙" } }))).toBe(1);
    await 设名单({ 纯教练: ["丙"] });
    expect(await 已结("纯教练")).toBe(false);
    expect(await 详情看得到("纯教练")).toBe(false);
    expect(await 以谁的身份(人.纯教练, () => prisma.project.count({ where: { name: "甲结束后转丙" } }))).toBe(0);
  });
  it("没结束的照现在的负责人算（丙名下在推的项目，带丙的看得到）", async () => {
    await 设名单({ 纯教练: ["丙"] });
    expect(await 看项目("纯教练")).toEqual(["丙项目"]);
  });
});

describe("统计按未收窄范围算：设名单前后汇总数一致（E-1220 不收统计）", () => {
  it("数据页汇总、待办计数不因设名单变；明细（项目列表）仍收窄", async () => {
    const { 项目现在 } = await import("@/packs/board/ui/overview/project-stats");
    const { 复盘待办计数 } = await import("@/packs/board/lib/board-todos-db");
    await 存(教练范围开关key, true);
    await 存(教练范围名单key, {});
    const 前 = JSON.stringify(await 以谁的身份(人.纯教练, () => 项目现在("CNY")));
    const 前待办 = JSON.stringify(await 以谁的身份(人.纯教练, () => 复盘待办计数()));
    await 设名单({ 纯教练: ["甲"] });
    expect(JSON.stringify(await 以谁的身份(人.纯教练, () => 项目现在("CNY")))).toBe(前);
    expect(JSON.stringify(await 以谁的身份(人.纯教练, () => 复盘待办计数()))).toBe(前待办);
    expect(await 看项目("纯教练")).toEqual(["甲项目"]);
    expect(JSON.stringify(await 以谁的身份(人.老板, () => 项目现在("CNY")))).toBe(前);
  });
});

describe("汇总点开的逐条明细按未收窄列（E-1220 第二条：名单照常列出，行数 = 汇总数）", () => {
  const 项目名们 = async (r: 谁, sp: Record<string, string>) => {
    const { 读项目列表 } = await import("@/lib/project/list");
    const d = await 以谁的身份(人[r], () => 读项目列表(当(r) as never, sp as never, 公海超时收回));
    return d.行.map((x) => x.name).sort();
  };
  beforeEach(async () => { await 存(教练范围开关key, true); await 设名单({ 纯教练: ["甲"] }); });
  it("项目名单：带汇总标（dz / open / stat / f=首页卡键）的教练照汇总范围列，行数 = 总管理；普通项目页仍只剩名单里的", async () => {
    const 全 = await 项目名们("老板", {});
    expect(全.length).toBeGreaterThan(1);
    for (const sp of [{ dz: "1" }, { open: "1" }, { stat: "2" }, { ss: "1" }] as Record<string, string>[]) {
      expect(await 项目名们("纯教练", sp), JSON.stringify(sp)).toEqual(await 项目名们("老板", sp));
    }
    expect(await 项目名们("纯教练", {})).toEqual(["甲项目"]);
    expect(await 项目名们("纯教练", { keyword: "丙" })).toEqual([]);
  });
  it("任务页签（待办列表）、超时未跟、缺沟通、将回公海：设名单前后条数相等，也等于总管理", async () => {
    const { 复盘待办of } = await import("@/packs/board/lib/board-todos-db");
    const { 缺沟通of, 将回公海of } = await import("@/packs/board/lib/review-extras-db");
    await raw.task.create({ data: { title: "丙在丙客户", customerId: 丙客户id, ownerId: 人.丙 } });
    忘掉企业版范围();
    const 取 = (谁id: string) => 以谁的身份(谁id, async () => JSON.stringify([(await 复盘待办of(undefined, {})).总数, (await 缺沟通of(undefined)).总数, (await 将回公海of(undefined)).预警.length]));
    expect(await 取(人.纯教练)).toBe(await 取(人.老板));
    // 收窄的待办（待办表本身）仍只剩范围内
    expect((await 以谁的身份(人.纯教练, () => prisma.task.findMany({ select: { title: true } }))).map((t) => t.title)).not.toContain("丙在丙客户");
  });
});

describe("提醒只发给还能看项目的人 / 勾了「销售教练」的教练确认加精（E-1220 审后修）", () => {
  beforeEach(async () => { await 存(教练范围开关key, true); await 设名单({ 纯教练: ["甲"] }); });
  it("主题提醒：项目移出教练范围（负责人不在名单）后不发给教练，负责人照发", async () => {
    const { 过能看项目的收件人 } = await import("@/packs/coach/lib/coach-topic-db");
    const 项目行 = (名: string) => raw.project.findFirstOrThrow({ where: { name: 名 }, select: { id: true, name: true, node: true, ...权限项目选, customer: { select: { pool: { select: { customerId: true } } } } } });
    const org = await 读组织();
    expect((await 过能看项目的收件人([人.纯教练, 人.甲], (await 项目行("甲项目")) as never, org)).sort()).toEqual([人.纯教练, 人.甲].sort());
    expect(await 过能看项目的收件人([人.纯教练, 人.丙], (await 项目行("丙项目")) as never, org)).toEqual([人.丙]);
  });
  it("勾了销售教练：负责人在名单内的录音能确认（写库不被只读拦），名单外的不能；没勾 / 没设人时照旧不能", async () => {
    const { 确认提名, 我的确认角色 } = await import("@/packs/coach/lib/recording-star");
    const 跟进 = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: 甲客户id, ownerId: 人.甲, occurredAt: new Date(1_000_000_000_000) } });
    const 附件 = await raw.attachment.create({ data: { followUpId: 跟进.id, name: "a.mp3", mime: "audio/mpeg", size: 1, sha256: "0".repeat(64), userId: 人.甲 } });
    const 星 = await raw.entRecordingStar.create({ data: { attachmentId: 附件.id, followUpId: 跟进.id, nominatorId: 人.乙 } });
    await 存("coach.star.confirmers", ["系统管理员"]);
    expect(我的确认角色(当("纯教练"), await 读组织(), 人.甲, ["销售教练"])).toEqual(["销售教练"]);
    expect(我的确认角色(当("纯教练"), await 读组织(), 人.丙, ["销售教练"])).toEqual([]);
    const 入 = { title: "开场", body: "先问用量", sceneId: null, bizLine: "内贸" };
    const 试 = (id: string) => 以谁的身份(人.纯教练, async () => 确认提名({ ...当("纯教练"), name: "纯教练" } as never, await 读组织(), id, 入, new Date(1_000_000_000_000), async () => true));
    expect((await 试(星.id)).ok).toBe(false); // 设置里没勾销售教练
    await 存("coach.star.confirmers", ["销售教练"]);
    const r = await 试(星.id);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 星.id } })).status).toBe("已确认");
    await 设名单({ 纯教练: [] });
    expect(我的确认角色(当("纯教练"), await 读组织(), 人.甲, ["销售教练"])).toEqual([]);
  });
});

describe("A4 统计另算一份范围只给收窄中的教练", () => {
  it("开关关着：统计里查一次和平常查一次，读组织成员的次数一样（不多算一遍范围）；收窄中的教练统计那份才另算", async () => {
    const { 统计按未收窄范围算 } = await import("@/lib/biz-core/coach-scope-stats");
    const 数次 = async (谁id: string, 统计: boolean) => {
      忘掉企业版范围();
      const spy = vi.spyOn(raw.user, "findMany");
      await 以谁的身份(谁id, () => (统计 ? 统计按未收窄范围算(() => prisma.customer.findMany({ select: { id: true } })) : prisma.customer.findMany({ select: { id: true } })));
      const n = spy.mock.calls.length;
      spy.mockRestore();
      return n;
    };
    await 存(教练范围开关key, false);
    expect(await 数次(人.乙, true)).toBe(await 数次(人.乙, false));
    expect(await 数次(人.纯教练, true)).toBe(await 数次(人.纯教练, false));
    await 存(教练范围开关key, true);
    await 设名单({ 纯教练: ["甲"] });
    expect(await 数次(人.乙, true)).toBe(await 数次(人.乙, false));
    expect(await 数次(人.纯教练, true)).toBeGreaterThan(await 数次(人.纯教练, false));
  });
});

describe("点进范围外的出提示、真不存在仍 404（判定函数）", () => {
  it("收窄中的教练：范围外的项目 / 客户 = 提示；不存在的 = 否；没收窄的人 = 否", async () => {
    const { 项目在教练范围外, 客户在教练范围外 } = await import("@/lib/enterprise/coach-scope-notice");
    await 存(教练范围开关key, true);
    await 设名单({ 纯教练: ["甲"] });
    const 丙项目id = (await raw.project.findFirstOrThrow({ where: { name: "丙项目" } })).id;
    expect(await 以谁的身份(人.纯教练, () => 项目在教练范围外(当("纯教练"), 丙项目id))).toBe(true);
    expect(await 以谁的身份(人.纯教练, () => 客户在教练范围外(当("纯教练"), 丙客户id))).toBe(true);
    expect(await 以谁的身份(人.纯教练, () => 项目在教练范围外(当("纯教练"), "不存在的id"))).toBe(false);
    expect(await 以谁的身份(人.纯教练, () => 客户在教练范围外(当("纯教练"), "不存在的id"))).toBe(false);
    expect(await 以谁的身份(人.老板, () => 项目在教练范围外(当("老板"), 丙项目id))).toBe(false);
    expect(await 以谁的身份(人.乙, () => 客户在教练范围外(当("乙"), 丙客户id))).toBe(false);
  });
});

describe("T-0550：非教练的请求不读已结项转手", () => {
  it("开关开、名单非空：老板 / 乙 / 甲读客户和项目，已结项转手那句（带 closedAt 条件的 project.findMany）一次都不跑；教练自己的请求才读", async () => {
    await 存(教练范围开关key, true);
    await 设名单({ 纯教练: ["甲"] });
    const p = await raw.project.create({ data: { name: "甲结束后转丙", customerId: 甲客户id, ownerId: 人.丙, creatorId: 人.甲, phase: "订单", node: "交付", closedAt: new Date(1000) } });
    await raw.projectNodeLog.create({ data: { projectId: p.id, userId: 人.老板, at: new Date(2000), kind: "transfer", fromOwnerId: 人.甲, toOwnerId: 人.丙, toPhase: "订单", toNode: "交付" } });
    忘掉企业版范围();
    const spy = vi.spyOn(raw.project, "findMany");
    const 读转手次数 = () => spy.mock.calls.filter(([a]) => !!(a as { where?: { closedAt?: unknown } } | undefined)?.where?.closedAt).length;
    for (const r of ["老板", "乙", "甲"] as const) {
      await 看客户(r);
      await 看项目(r);
    }
    expect(读转手次数()).toBe(0);
    await 看项目("纯教练");
    expect(读转手次数()).toBeGreaterThan(0);
    spy.mockRestore();
  });
});

describe("系统管理员不受影响", () => {
  it("开着开关、给别人设了名单，系统管理员仍看全部", async () => {
    await 存(教练范围开关key, true);
    await 设名单({ 纯教练: ["甲"] });
    expect(await 看客户("老板")).toEqual(全部客户);
  });
});

describe("第三段：入口逐个核（E-1220，纯教练设名单 = 甲）", () => {
  beforeEach(async () => { await 存(教练范围开关key, true); await 设名单({ 纯教练: ["甲"] }); });

  it("看板「再看一列」和第一列同一口径：汇总点开（dz=1）的名单各列总数 = 总管理；普通看板仍只剩名单里的", async () => {
    const { 读项目列表, 读看板一列 } = await import("@/lib/project/list");
    const 首 = await 以谁的身份(人.老板, () => 读项目列表(当("老板") as never, { dz: "1" } as never, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 每列 = (首 as unknown as { 每列?: Map<string, unknown> | Record<string, unknown> }).每列;
    const 键们 = 每列 instanceof Map ? [...每列.keys()] : Object.keys(每列 ?? {});
    expect(键们.length).toBeGreaterThan(0);
    const 总数们 = async (r: 谁, sp: Record<string, string>) => {
      let 合 = 0;
      for (const 列 of 键们) 合 += (await 以谁的身份(人[r], () => 读看板一列(当(r) as never, { ...sp, sort: undefined } as never, 列, 0, 20)))?.总 ?? 0;
      return 合;
    };
    const 全 = await 总数们("老板", { dz: "1" });
    expect(全).toBeGreaterThan(1);
    expect(await 总数们("纯教练", { dz: "1" })).toBe(全);
    expect(await 总数们("纯教练", {})).toBe(1);
  });

  it("页头「从汇总点开的名单」标签：只给收窄中的教练；别人、开关关着都没有；关掉标签后（连 open / stat / ss / 首页卡一起清）回到收窄", async () => {
    const { 读项目列表 } = await import("@/lib/project/list");
    const { 汇总点开的名单, 去掉汇总标 } = await import("@/lib/biz-core/stats-start-pure");
    const 看 = (r: 谁, sp: Record<string, string>) => 以谁的身份(人[r], () => 读项目列表(当(r) as never, sp as never, 公海超时收回));
    const 在跟 = { dz: "1", open: "1", stat: "2", ss: "1", f: "key" };
    expect((await 看("纯教练", 在跟)).汇总名单中).toBe(true);
    expect("汇总名单中" in (await 看("纯教练", {}))).toBe(false);
    expect("汇总名单中" in (await 看("老板", 在跟))).toBe(false);
    const 关后 = { ...在跟, ...去掉汇总标(在跟) };
    expect(汇总点开的名单(关后)).toBe(false);
    expect((await 看("纯教练", 关后)).总数).toBe(1);
    expect(去掉汇总标({ f: "await-assign" })).not.toHaveProperty("f");
    await 存(教练范围开关key, false);
    expect("汇总名单中" in (await 看("纯教练", 在跟))).toBe(false);
  });

  it("232：首页「还没填签约日期」点开（f=no-sign-date）算汇总名单：纯教练 / 兼销管的教练 / 总管理，N = 点开的条数，教练挂汇总标签", async () => {
    const { 读项目列表 } = await import("@/lib/project/list");
    const { 公海超时收回 } = await import("@/lib/flows/timeout-reclaim");
    const { 数未填签约日期 } = await import("@/lib/enterprise/home-cards-db");
    const { 汇总点开的名单 } = await import("@/lib/biz-core/stats-start-pure");
    expect(汇总点开的名单({ f: "no-sign-date" })).toBe(true);
    for (const [属, 客户id, 名] of [["甲", 甲客户id, "甲老订单"], ["丙", 丙客户id, "丙老订单"]] as const)
      await raw.project.create({ data: { name: 名, customerId: 客户id, ownerId: 人[属], creatorId: 人[属], phase: "订单", node: "生产备货" } });
    for (const r of ["纯教练", "兼销管", "老板"] as const) {
      const n = await 以谁的身份(人[r], () => 数未填签约日期(当(r)));
      const 单 = await 以谁的身份(人[r], () => 读项目列表(当(r) as never, { f: "no-sign-date" } as never, 公海超时收回));
      expect([r, n, 单.总数]).toEqual([r, 单.总数, 单.总数]);
      expect(n).toBeGreaterThan(0);
      expect("汇总名单中" in 单).toBe(r !== "老板");
    }
  });

  it("全局搜索：客户、项目、联系人都只剩名单里的人 + 公海", async () => {
    const { 全局搜索 } = await import("@/actions/global-search");
    当("纯教练");
    const r = await 以谁的身份(人.纯教练, () => 全局搜索("客户"));
    expect(r.客户.map((x) => x.name).sort()).toEqual(["公海客户", "甲客户"]);
    const p = await 以谁的身份(人.纯教练, () => 全局搜索("项目"));
    expect(p.项目.map((x) => x.name)).toEqual(["甲项目"]);
    const c = await 以谁的身份(人.纯教练, () => 全局搜索("联系人"));
    expect(c.联系人.map((x) => x.name).sort()).not.toContain("乙客户联系人");
    expect(c.联系人.map((x) => x.name)).not.toContain("丙客户联系人");
  });

  it("客户 / 项目历史变更：范围外的客户进不去（看得到的客户 = null、可看项目 = 空）", async () => {
    const { 看得到的客户, 客户页可看项目 } = await import("@/app/(app)/customers/[id]/history-data");
    expect(await 以谁的身份(人.纯教练, () => 看得到的客户(甲客户id))).not.toBeNull();
    expect(await 以谁的身份(人.纯教练, () => 看得到的客户(丙客户id))).toBeNull();
    expect(await 以谁的身份(人.纯教练, () => 客户页可看项目(当("纯教练") as never, 丙客户id))).toEqual([]);
    expect((await 以谁的身份(人.纯教练, () => 客户页可看项目(当("纯教练") as never, 甲客户id))).length).toBe(1);
  });

  it("疑似重复清单：范围外两家同名客户不进纯教练的清单；写（标不是同一个人）被只读拦", async () => {
    const { 疑似重复页, 标不是同一个人 } = await import("@/lib/enterprise/dupe-groups");
    const { 权限组织 } = await import("@/lib/biz-core/org");
    const 重名 = async (属: 谁) => raw.customer.create({ data: { name: "同名重复公司", phone: "", salesOwnerId: 人[属] } });
    const [a, b] = [await 重名("乙"), await 重名("丙")];
    const 我 = 当("纯教练");
    const 页 = await 以谁的身份(人.纯教练, async () => 疑似重复页(prisma, 我 as never, await 权限组织()));
    expect(页.共).toBe(0);
    expect(JSON.stringify(页)).not.toContain("同名重复公司");
    const 写 = await 以谁的身份(人.纯教练, async () => 标不是同一个人(prisma, 我 as never, await 权限组织(), [a.id, b.id]).catch((e: unknown) => ({ ok: false as const, error: String(e) })));
    expect(写.ok).toBe(false);
    // 总管理仍看得到这一组
    const 管 = await 以谁的身份(人.老板, async () => 疑似重复页(prisma, 当("老板") as never, await 权限组织()));
    expect(管.共).toBeGreaterThan(0);
  });

  it("线索待签收（待分配新线索）：纯教练没有这一行（不能分配线索），总管理照有", async () => {
    const { 待分配范围 } = await import("@/lib/biz-core/await-assign-scope");
    expect(await 以谁的身份(人.纯教练, () => 待分配范围(当("纯教练") as never))).toBeNull();
    expect(await 以谁的身份(人.老板, () => 待分配范围(当("老板") as never))).not.toBeNull();
  });

  it("导出：纯教练不是总管理，不能导出（本来就不放行，不用另收）", async () => {
    const { 能导入导出 } = await import("@/lib/enterprise/import-perm");
    expect(await 以谁的身份(人.纯教练, () => 能导入导出(当("纯教练")))).toBe(false);
    expect(await 以谁的身份(人.老板, () => 能导入导出(当("老板")))).toBe(true);
  });

  it("AI 工具逐个：找客户 / 读客户 / 列项目 / 查记录（客户、项目、联系人表）只回名单里的人 + 公海", async () => {
    const { TOOLS } = await import("@/lib/agent/tools");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;
    const ctx = { userId: 人.纯教练, userName: "纯教练", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
    const 跑 = async (name: string, args: Record<string, unknown>) => JSON.stringify((await 以谁的身份(人.纯教练, () => 用(name).run(args, ctx))).data);
    const 范围外 = ["乙客户", "丙客户", "停用客户", "乙客户联系人", "丙客户联系人", "丙项目"];
    const 无 = (s: string) => { for (const x of 范围外) expect(s, x).not.toContain(x); };
    const a = await 跑("search_customers", { query: "客户", scope: "team" });
    无(a); expect(a).toContain("甲客户");
    无(await 跑("search_customers", { scope: "pool" }));
    const g = await 跑("get_customer", { id: 丙客户id });
    无(g);
    expect(await 跑("get_customer", { id: 甲客户id })).toContain("甲客户");
    const p = await 跑("list_projects", { result: "全部" });
    无(p); expect(p).toContain("甲项目");
    for (const 表 of ["客户", "项目", "联系人"]) 无(await 跑("query_records", { 表, 条件: [], 取: 50 }));
    无(await 跑("find_person", { name: "联系人" }));
    无(await 跑("search_followups", { keyword: "客户" }));
    无(await 跑("get_my_plans", {}));
  });
});
