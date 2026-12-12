/**
 * 虚线下属客户下能建项目（自己 / 实线下属项目挂着时），改客户字段仍只读（P-看-01）。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack4-"));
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

import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";

const 兼 = "s4_mgr_coach"; // sales_mgr + coach
const 纯 = "s4_mgr"; // sales_mgr（不兼教练）
const 实下 = "s4_sub"; // sales，兼 的实线下属
const 虚下 = "s4_dot"; // sales，兼 与 纯 的虚线下属
const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
let 序 = 0;
const 客 = (name: string, salesOwnerId: string) => raw.customer.create({ data: { name, salesOwnerId, phone: `138${String(++序).padStart(8, "0")}` } });
const 挂项目 = (customerId: string, ownerId: string) => raw.project.create({ data: { name: `项目-${序}`, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
const 被拦 = async (f: () => Promise<unknown>) => {
  try { await f(); } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : `别的错：${(e as Error).message}`; }
  return "放行";
};
const 改 = (id: string) => () => db.customer.update({ where: { id }, data: { remark: `改-${Date.now()}` } });

let 无项目: { id: string }, 兼自己项目: { id: string }, 兼下属项目: { id: string };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "CustomerPool", "Contact", "Lead", "Opportunity"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"'); // 同一片里前面的用例可能留下渠道，负责人指着 User，不清就删不动
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [兼, 纯, 实下, 虚下]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 兼, bizRole: "sales_mgr,coach" },
      { userId: 纯, bizRole: "sales_mgr" },
      { userId: 实下, bizRole: "sales", managerId: 兼 },
      { userId: 虚下, bizRole: "sales", dottedManagerId: 兼 },
    ],
  });
  无项目 = await 客("虚线客户-无项目", 虚下);
  兼自己项目 = await 客("虚线客户-兼自己项目", 虚下);
  兼下属项目 = await 客("虚线客户-兼实线下属项目", 虚下);
  await 挂项目(兼自己项目.id, 兼);
  await 挂项目(兼下属项目.id, 实下);
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 建项目 = (客id: string, uid: string) => () => db.project.create({ data: { name: "新项目", customerId: 客id, ownerId: uid, creatorId: uid, phase: "商机", node: "明确需求" } });

// 影响面钉住（3.1a 审后建议 2）：visibility.ts 读那支摘掉「自己 / 实线下属负责的项目挂着的客户」只影响数据层新建（建项目等）；
// 虚线下属客户的字段仍整户只读（只读客户 读 → "全"，虚线上级只能看不能改），兼教练与纯销售管理一致
describe("3.1a 审后建议：虚线下属的客户，项目负责人是自己 / 实线下属", () => {
  it("销售管理 + 教练：没挂这样的项目 → 新建、改字段都拦", async () => {
    expect(await 作为(兼, () => 被拦(建项目(无项目.id, 兼)))).toBe("拦");
    expect(await 作为(兼, () => 被拦(改(无项目.id)))).toBe("拦");
  });
  it("销售管理 + 教练：项目负责人是自己 / 实线下属 → 下面能建项目；改客户字段仍只读", async () => {
    expect(await 作为(兼, () => 被拦(建项目(兼自己项目.id, 兼)))).toBe("放行");
    expect(await 作为(兼, () => 被拦(建项目(兼下属项目.id, 兼)))).toBe("放行");
    expect(await 作为(兼, () => 被拦(改(兼自己项目.id)))).toBe("拦");
    expect(await 作为(兼, () => 被拦(改(兼下属项目.id)))).toBe("拦");
  });
  it("纯销售管理（不兼教练）同场景：与兼教练一致", async () => {
    const 纯虚下 = "s4_dot_pure";
    await raw.user.create({ data: { id: 纯虚下, email: `${纯虚下}@x.com`, name: 纯虚下, password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 纯虚下, bizRole: "sales", dottedManagerId: 纯 } });
    const 纯自己 = await 客("纯-虚线客户-自己项目", 纯虚下);
    const 纯无项目 = await 客("纯-虚线客户-无项目", 纯虚下);
    await 挂项目(纯自己.id, 纯);
    忘掉企业版范围();
    expect(await 作为(纯, () => 被拦(建项目(纯自己.id, 纯)))).toBe("放行");
    expect(await 作为(纯, () => 被拦(改(纯自己.id)))).toBe("拦");
    expect(await 作为(纯, () => 被拦(建项目(纯无项目.id, 纯)))).toBe("拦");
    expect(await 作为(纯, () => 被拦(改(纯无项目.id)))).toBe("拦");
  });
});
