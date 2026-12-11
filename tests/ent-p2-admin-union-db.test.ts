/**
 * P2 乙 3.1b 阶段一：数据层写拦截（team-scope）按并集放行「自己负责的」（P-角色-02）。
 * 只读管理员单身份：任何业务数据写都拒；兼销售 / 销管：自己负责的能写、别人负责的拒；设了业务线的兼销售同；兼总管理 = 总管理（不限定）。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-admin-union-"));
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

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";

const 只读 = "ua_ro"; // admin
const 兼售 = "ua_as"; // admin + sales
const 兼管 = "ua_am"; // admin + sales_mgr
const 线售 = "ua_asl"; // admin + sales，设了业务线
const 总兼 = "ua_ad"; // admin + director（老数据，总管理压过）
const 他 = "ua_o"; // sales
const 线管 = "ua_aml"; // admin + sales_mgr，设了业务线（外贸）
const 线下 = "ua_sub"; // sales，线管的实线直属下属，外贸
const 线外 = "ua_out"; // sales，内贸，不在线管名下
const 虚下 = "ua_dot"; // sales，内贸，线管的虚线下属

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
let 序 = 0;
const 项 = async (name: string, ownerId: string) => {
  const c = await raw.customer.create({ data: { name: `客-${name}`, phone: `137${String(++序).padStart(8, "0")}`, salesOwnerId: ownerId } });
  return raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
};
const 改名 = (id: string, name: string) => prisma.project.update({ where: { id }, data: { name } });

const 项目: Record<string, Awaited<ReturnType<typeof 项>>> = {};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "CustomerPool", "Contact", "Opportunity", "Lead"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  // 共用的 prisma/test.db 里别的用例可能留下 Channel（外键指向 User），不清掉下面删 User 会整文件挂（PR #699 CI 分片 5 此处外键失败）
  try { await raw.$executeRawUnsafe('DELETE FROM "Channel"'); } catch { /* 表名不在就算了 */ }
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [只读, 兼售, 兼管, 线售, 总兼, 他, 线管, 线下, 线外, 虚下]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 只读, bizRole: "admin" },
      { userId: 兼售, bizRole: "admin,sales" },
      { userId: 兼管, bizRole: "admin,sales_mgr" },
      { userId: 线售, bizRole: "admin,sales", line: "外贸" },
      { userId: 总兼, bizRole: "admin,director" },
      { userId: 他, bizRole: "sales" },
      { userId: 线管, bizRole: "admin,sales_mgr", line: "外贸" },
      { userId: 线下, bizRole: "sales", line: "外贸", managerId: 线管 },
      { userId: 线外, bizRole: "sales", line: "内贸" },
      { userId: 虚下, bizRole: "sales", line: "内贸", dottedManagerId: 线管 },
    ],
  });
  for (const [k, id] of Object.entries({ 兼售, 兼管, 线售, 他, 线下, 线外, 虚下 })) 项目[k] = await 项(`项目-${k}`, id);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("数据层写：只读管理员单身份一律拒", () => {
  it("改别人的、改自己名下没有的：都拒，话是管理员只能看", async () => {
    await expect(作为(只读, () => 改名(项目.他.id, "x"))).rejects.toThrow(/管理员只能看/);
    await expect(作为(只读, () => 改名(项目.兼售.id, "x"))).rejects.toThrow(/管理员只能看/);
  });
  it("读：看得到全部", async () => {
    const 们 = await 作为(只读, () => prisma.project.findMany({ select: { id: true } }));
    expect(们.length).toBe(7);
  });
});

describe("数据层写：兼销售 / 销管按并集放行自己负责的", () => {
  it("兼销售：改自己的项目放行，改别人的拒", async () => {
    await 作为(兼售, () => 改名(项目.兼售.id, "改了-兼售"));
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目.兼售.id } })).name).toBe("改了-兼售");
    await expect(作为(兼售, () => 改名(项目.他.id, "x"))).rejects.toThrow();
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目.他.id } })).name).toBe("项目-他");
  });
  it("兼销管：改自己的放行，改别人的拒", async () => {
    await 作为(兼管, () => 改名(项目.兼管.id, "改了-兼管"));
    await expect(作为(兼管, () => 改名(项目.他.id, "x"))).rejects.toThrow();
  });
  it("兼销售 / 销管：读得到全部（看全部）", async () => {
    expect((await 作为(兼售, () => prisma.project.findMany({ select: { id: true } }))).length).toBe(7);
    expect((await 作为(兼管, () => prisma.project.findMany({ select: { id: true } }))).length).toBe(7);
  });
  it("设了业务线的兼销售：自己的能改，别人的拒", async () => {
    await 作为(线售, () => 改名(项目.线售.id, "改了-线售"));
    await expect(作为(线售, () => 改名(项目.他.id, "x"))).rejects.toThrow();
  });
  it("兼总管理的老数据：总管理压过，不限定", async () => {
    await 作为(总兼, () => 改名(项目.他.id, "总管理改的"));
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目.他.id } })).name).toBe("总管理改的");
  });
});

describe("3.1b 审后必改 2：设了业务线的兼销管（aml）按普通销管写，读并入本线", () => {
  it("转实线下属的项目：数据层能改（和权限层 能转让项目 一致）；线外、虚线下属的不能改", async () => {
    const { 读组织 } = await import("@/lib/enterprise/org");
    const { 能转让项目 } = await import("@/lib/enterprise/permissions");
    const org = await 读组织();
    expect(能转让项目({ id: 线管 }, { ownerId: 线下 }, org)).toBe(true);
    await 作为(线管, () => 改名(项目.线下.id, "改了-线下"));
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目.线下.id } })).name).toBe("改了-线下");
    await expect(作为(线管, () => 改名(项目.线外.id, "x"))).rejects.toThrow();
    await expect(作为(线管, () => 改名(项目.虚下.id, "x"))).rejects.toThrow();
    expect(能转让项目({ id: 线管 }, { ownerId: 线外 }, org)).toBe(false);
  });
  it("读：本线（含实线下属）、虚线下属的项目看得到；内贸线外实线无关的看不到", async () => {
    const 编号们 = (await 作为(线管, () => prisma.project.findMany({ select: { id: true } }))).map((x) => x.id);
    expect(编号们).toEqual(expect.arrayContaining([项目.线下.id, 项目.线售.id, 项目.虚下.id]));
    expect(编号们).not.toContain(项目.他.id);
    expect(编号们).not.toContain(项目.线外.id);
  });
});

describe("3.1b 审后建议：设线兼销管，实线下属但不在本线（内贸）的项目", () => {
  const 下内 = "ua_subin"; // sales，内贸，线管的实线直属下属，但不在本线
  it("读得到（下属）、写不了、转不了；公海里的本线项目不进卡点可见范围（C-01）", async () => {
    await raw.user.create({ data: { id: 下内, email: `${下内}@x.com`, name: 下内, password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 下内, bizRole: "sales", line: "内贸", managerId: 线管 } });
    忘掉企业版范围();
    const 内项 = await 项("下属内贸", 下内);
    const { 读组织 } = await import("@/lib/enterprise/org");
    const { 能转让项目 } = await import("@/lib/enterprise/permissions");
    const org = await 读组织();
    expect((await 作为(线管, () => prisma.project.findMany({ select: { id: true } }))).map((x) => x.id)).toContain(内项.id);
    await expect(作为(线管, () => 改名(内项.id, "x"))).rejects.toThrow();
    expect(能转让项目({ id: 线管 }, { ownerId: 下内 }, org)).toBe(false);
    // 卡点（C-01）：并入的本线项目条件要带 pooledAt: null。夹具里公海项目的客户本来就经客户那一支看得到，所以单测限定条件本身
    const { 限定条件 } = await import("@/lib/team-scope");
    const 记号 = { ownerId: { in: ["线内记号"] } };
    const 条件 = JSON.stringify(限定条件("EntBlocker", [线管], false, undefined, { 本人: 线管, 项目: 记号, 客户: {}, 并入: true } as never));
    expect(条件).toContain(JSON.stringify({ AND: [{ pooledAt: null }, 记号] }));
  });
});
