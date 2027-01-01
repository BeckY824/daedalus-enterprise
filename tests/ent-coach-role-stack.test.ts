/**
 * 教练申请入组的身份与能力开关（P-教练-28 申请人须是教练；P-教练-25 角色并集：兼教练算教练）：纯教练、兼教练、非教练三种；项目能力关着时一律拒（走 能力()，不走 企业版()）。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack2-"));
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

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读组织 } from "@/lib/enterprise/org";
import { invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取, 能力表 } from "@/lib/capability";
import { 申请入组, 能申请入组, 待我批的申请, 批入组申请 } from "@/lib/project/db";
import { 申请已过期 } from "@/lib/project-core/db";
const 项目待批申请 = async (projectId: string) => (await raw.projectMember.findMany({ where: { projectId, inviteStatus: "APPLYING" }, select: { id: true, userId: true, createdAt: true } })).filter((r) => !申请已过期(r.createdAt)); // 12-11：T-0333 版没有 项目待批申请，直接查表

const 叠 = "st_stack"; // project_ops + coach
const 纯教 = "st_coach"; // coach
const 老板 = "st_boss"; // director
const 他 = "st_other"; // sales：别人的项目
const 他下 = "st_sub"; // sales，叠 的实线下属

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 我 = (id: string) => ({ id, role: "SALES" });
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
let 序 = 0;
const 电话 = () => `139${String(++序).padStart(8, "0")}`;
const 客 = (name: string, salesOwnerId: string) => raw.customer.create({ data: { name, phone: 电话(), salesOwnerId } });
const 项 = async (name: string, ownerId: string) => {
  const c = await 客(`项目客-${name}`, ownerId);
  return raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
};

let 别人的项目: Awaited<ReturnType<typeof 项>>;
let 进组的项目: Awaited<ReturnType<typeof 项>>;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "CustomerPool", "Contact"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  // 清 User 前，引用它的子表（直接 + 间接，按库里外键现查）可能还留着拷来的库里的行（表名清单永远补不全）：只删这些表，被外键拦住的下一轮再删；
  // 不碰全文检索虚表和它们的触发器链（整库乱删会把 FTS 删坏）
  const 表们 = (await raw.$queryRawUnsafe<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'")).map((r) => r.name);
  const 父表 = new Map<string, string[]>();
  for (const t of 表们) 父表.set(t, (await raw.$queryRawUnsafe<{ table: string }[]>(`PRAGMA foreign_key_list("${t}")`)).map((r) => r.table));
  const 子孙 = new Set<string>(["User"]);
  for (let 变 = true; 变; ) { 变 = false; for (const [t, ps] of 父表) if (!子孙.has(t) && ps.some((p) => 子孙.has(p))) { 子孙.add(t); 变 = true; } }
  let 剩 = [...子孙].filter((t) => t !== "User" && t !== "Customer");
  while (剩.length) {
    const 没删掉: string[] = [];
    for (const t of 剩) { try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { 没删掉.push(t); } }
    if (没删掉.length === 剩.length) break;
    剩 = 没删掉;
  }
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [叠, 纯教, 老板, 他, 他下]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 叠, bizRole: "project_ops,coach" },
      { userId: 纯教, bizRole: "coach" },
      { userId: 老板, bizRole: "director" },
      { userId: 他, bizRole: "sales" },
      { userId: 他下, bizRole: "sales", managerId: 叠 },
    ],
  });
  await 项("自己的", 叠);
  别人的项目 = await 项("别人的", 他);
  进组的项目 = await 项("进组的", 他);
  await 项("下属的", 他下);
  await raw.projectMember.create({ data: { projectId: 进组的项目.id, userId: 叠, inviteStatus: "JOINED" } });
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("P-教练-28 / 25：谁能申请入组", () => {
  const 申请 = (id: string, pid: string) => 作为(id, () => 申请入组(我(id), pid));
  const 能 = async (id: string) => 能申请入组(我(id), { ownerId: 他, pooledAt: null }, await 读组织(), false);

  it("纯教练能、兼教练（项目运营 + 教练）能、非教练（销售、总管理）不能", async () => {
    expect(await 能(纯教)).toBe(true);
    expect(await 能(叠)).toBe(true);
    expect(await 能(他下)).toBe(false);
    expect(await 能(老板)).toBe(false);
  });
  it("服务端：三种身份各申请一次，非教练被拒并说清楚，教练两种写成等批", async () => {
    expect(await 申请(他下, 别人的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("销售教练") });
    expect(await 申请(老板, 别人的项目.id)).toMatchObject({ ok: false });
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true, 负责人: 他 });
    expect(await 申请(叠, 别人的项目.id)).toMatchObject({ ok: true, 负责人: 他 });
    expect((await 项目待批申请(别人的项目.id)).map((x) => x.userId).sort()).toEqual([叠, 纯教].sort());
  });
  it("项目能力关着：判断和服务端都拒，不写行", async () => {
    const 另 = await raw.project.create({ data: { name: "能力关着的", customerId: (await raw.customer.create({ data: { name: "关着客", phone: "13900009999", salesOwnerId: 他 } })).id, ownerId: 他, creatorId: 他, phase: "商机", node: "明确需求" } });
    const 还原 = 注入开关读取((k) => (k === 能力表.项目 ? false : undefined));
    try {
      expect(await 能(纯教)).toBe(false);
      expect(await 申请(纯教, 另.id)).toMatchObject({ ok: false });
      expect(await raw.projectMember.count({ where: { projectId: 另.id } })).toBe(0);
    } finally { 还原(); }
  });
  it("项目能力关着：待我批的申请 / 批项目入组申请 也拒或返回空，不改行", async () => {
    const 另 = await raw.project.create({ data: { name: "能力关着的二", customerId: (await raw.customer.create({ data: { name: "关着客二", phone: "13900009998", salesOwnerId: 他 } })).id, ownerId: 他, creatorId: 他, phase: "商机", node: "明确需求" } });
    const 行 = await raw.projectMember.create({ data: { projectId: 另.id, userId: 纯教, inviteStatus: "APPLYING" } });
    const 还原 = 注入开关读取((k) => (k === 能力表.项目 ? false : undefined));
    try {
      expect(await 作为(他, () => 待我批的申请(我(他)))).toEqual([]);
      expect(await 作为(他, () => 批入组申请(我(他), 行.id, true))).toMatchObject({ ok: false });
      expect((await raw.projectMember.findUnique({ where: { id: 行.id } }))?.inviteStatus).toBe("APPLYING");
    } finally { 还原(); await raw.projectMember.delete({ where: { id: 行.id } }); }
  });
});
