/**
 * 兼教练读范围里「自己负责项目挂着的同事客户」的判定（3.1a 审后建议 1）：不再整批带项目关联；行为不变，并量一次耗时。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack5-"));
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

const 兼 = "s5_mgr_coach"; // sales_mgr + coach
const 纯 = "s5_mgr"; // sales_mgr（不兼教练）
const 实下 = "s5_sub"; // sales，兼 的实线下属
const 虚下 = "s5_dot"; // sales，兼 与 纯 的虚线下属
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

const 客户数 = 20_000;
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
  无项目 = await 客("同事客户-无项目", 虚下);
  兼自己项目 = await 客("同事客户-兼自己项目", 虚下);
  兼下属项目 = await 客("同事客户-兼实线下属项目", 实下);
  await 挂项目(兼自己项目.id, 兼);
  await 挂项目(兼下属项目.id, 实下);
  // 规模：2 万客户、每户 4 个项目（共 8 万），都是同事的
  const 批 = 2000;
  for (let i = 0; i < 客户数; i += 批) {
    const n = Math.min(批, 客户数 - i);
    await raw.customer.createMany({ data: Array.from({ length: n }, (_, k) => ({ id: `s5-c${i + k}`, name: `规模客户${i + k}`, phone: `139${String(10_000_000 + i + k)}`, salesOwnerId: 虚下 })) });
    for (let j = 0; j < 4; j++) await raw.project.createMany({ data: Array.from({ length: n }, (_, k) => ({ id: `s5-p${j}-${i + k}`, name: `规模项目`, customerId: `s5-c${i + k}`, ownerId: 虚下, creatorId: 虚下, phase: "商机", node: "明确需求" })) });
  }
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

describe("3.1a 审后建议 1：兼教练算可读范围", () => {
  it("自己 / 实线下属负责的项目挂着的同事客户仍可在其下建项目；别人的仍拦；改字段仍只读", async () => {
    expect(await 作为(兼, () => 被拦(建项目(兼自己项目.id, 兼)))).toBe("放行");
    expect(await 作为(兼, () => 被拦(建项目(兼下属项目.id, 兼)))).toBe("放行");
    expect(await 作为(兼, () => 被拦(建项目(无项目.id, 兼)))).toBe("拦");
    expect(await 作为(兼, () => 被拦(建项目("s5-c7", 兼)))).toBe("拦");
    expect(await 作为(兼, () => 被拦(改(兼自己项目.id)))).toBe("拦");
    expect(await 作为(兼, () => 被拦(改(无项目.id)))).toBe("拦");
  });
  it("纯销售（实线下属）自己负责项目挂着的同事客户：读范围外，不受影响", async () => {
    expect(await 作为(实下, () => 被拦(改(兼下属项目.id)))).toBe("放行");
  });
  it("耗时：8 万项目规模下算一次范围", async () => {
    const 次: number[] = [];
    for (let i = 0; i < 5; i++) {
      忘掉企业版范围();
      const t = performance.now();
      await 作为(兼, async () => db.customer.count({ where: { id: "s5-c1" } }));
      次.push(performance.now() - t);
    }
    次.sort((a, b) => a - b);
    console.log(`范围耗时(ms) 各次=${次.map((x) => x.toFixed(0)).join(",")} 中位数=${次[2].toFixed(0)}`);
    expect(次[2]).toBeLessThan(30_000);
  }, 120_000);
});
