/**
 * 首页「待办 N」抽屉的服务端（第四趟审后修，T-1092）：标完成点两下只记一条操作记录；抽屉只取最早到期的前 50 条、总数另查，
 * 查库次数不随条数涨；能不能勾和 toggleTask 那道判断一个结果；红字用的到期数不含项目下一步。骨架同 ent-customer-items-perm。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-home-todo-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir, 票: undefined as string | undefined, 句: [] as string[] };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  (raw.$on as unknown as (e: "query", f: (x: { query: string }) => void) => void)("query", (e) => { if (e.query !== "SELECT 1") 临时.句.push(e.query); });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: (n: string) => (n === "crm_session" && 临时.票 ? { value: 临时.票 } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 项目模式开着（企业版现在的用法）
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { SignJWT } from "jose";
import { defaultClient as raw } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { toggleTask } from "@/app/(app)/customers/[id]/actions";
import { 取首页待办 } from "@/app/(app)/dashboard/todo-actions";
import { 本人勾完成挡 } from "@/lib/enterprise/follow-perm";
import { 数本人到期, 数提醒 } from "@/lib/enterprise/reminders-db";
import { 等日志齐 } from "./query-log";

/** 人：代称 → 用户 id */
const 人 = {
  老板: "p_boss", // director，账号 SALES（只认业务角色）
  组长: "p_mgr", // sales_mgr，上级 老板
  销售甲: "p_a", // sales，上级 组长
  销售乙: "p_b", // sales，上级 组长
  销售丙: "p_c", // sales，上级 老板（另一组）
  没角色: "p_none", // 账号 ADMIN，没有业务角色 → 没权限
} as const;
type 谁 = keyof typeof 人;

const 客户 = { 甲的: "", 乙的: "", 丙的: "", 公海: "" };

/** 固定时钟：从纪元起算的某一天，北京中午 */
const 此刻 = 12_000 * 86_400_000 + 4 * 3_600_000;
vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
const 签票 = (sub: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
async function 作为<R>(r: 谁, f: () => Promise<R>): Promise<R> {
  临时.票 = await 签票(人[r]);
  忘掉企业版范围();
  try {
    return await f();
  } finally {
    临时.票 = undefined;
  }
}
/** 调一个写操作：抛错（入口拦下、只读错误、FORBIDDEN）都当「被拒」，回的 { ok:false } 也是被拒 */
async function 试<R>(r: 谁, f: () => Promise<R>): Promise<{ 成了: boolean; 回: unknown }> {
  try {
    const 回 = await 作为(r, f);
    const 成了 = !(回 && typeof 回 === "object" && "ok" in 回 && (回 as { ok: unknown }).ok === false) && !(回 && typeof 回 === "object" && "错" in 回);
    return { 成了, 回 };
  } catch (e) {
    return { 成了: false, 回: String((e as { digest?: string })?.digest ?? e) };
  }
}

const 存设置 = (key: string, v: unknown) => raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
async function 开规则(on: boolean) {
  await 存设置(规则.按组织看客户.key, on);
  invalidateSettingsCache();
  忘掉企业版范围();
}

async function 重建() {
  for (const t of ["AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUpProject", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "Project", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) {
    await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "没角色" ? "ADMIN" : "SALES", active: true } });
  }
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.老板 },
      { userId: 人.销售甲, bizRole: "sales", managerId: 人.组长 },
      { userId: 人.销售乙, bizRole: "sales", managerId: 人.组长 },
      { userId: 人.销售丙, bizRole: "sales", managerId: 人.老板 },
    ],
  });
  客户.甲的 = (await raw.customer.create({ data: { name: "甲的客户", phone: "13800220001", salesOwnerId: 人.销售甲 } })).id;
  客户.乙的 = (await raw.customer.create({ data: { name: "乙的客户", phone: "13800220002", salesOwnerId: 人.销售乙 } })).id;
  客户.丙的 = (await raw.customer.create({ data: { name: "丙的客户", phone: "13800220003", salesOwnerId: 人.销售丙 } })).id;
  客户.公海 = (await raw.customer.create({ data: { name: "公海客户", phone: "13800220004", salesOwnerId: 人.老板 } })).id;
  await raw.customerPool.create({ data: { customerId: 客户.公海 } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  临时.票 = undefined;
  await 重建();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});


const 天 = 86_400_000;
/** 相对现在往后 n 天（负 = 逾期） */
const 过 = (n: number) => new Date(此刻 + n * 天);
const 建待办 = (customerId: string, ownerId: string, title = "寄样", dueAt: Date | null = 过(1)) => raw.task.create({ data: { title, customerId, ownerId, dueAt } });
const 建计划 = (customerId: string, ownerId: string, subject = "回访", plannedAt = 过(1)) => raw.followPlan.create({ data: { subject, plannedAt, method: "电话", customerId, ownerId } });
const 审计数 = (entityId: string) => raw.auditLog.count({ where: { entity: "Task", entityId } });

beforeEach(async () => { await 开规则(true); });

describe("标完成点两下", () => {
  it("第二下不再记操作记录、不改首次完成时间；撤销照记", async () => {
    const t = await 建待办(客户.甲的, 人.销售甲);
    expect((await 作为("销售甲", () => toggleTask(t.id, true))).ok).toBe(true);
    const 首次 = (await raw.task.findUniqueOrThrow({ where: { id: t.id } })).doneAt;
    await new Promise((r) => setTimeout(r, 5));
    expect((await 作为("销售甲", () => toggleTask(t.id, true))).ok).toBe(true);
    expect((await raw.task.findUniqueOrThrow({ where: { id: t.id } })).doneAt).toEqual(首次);
    expect(await 审计数(t.id)).toBe(1);
    expect((await 作为("销售甲", () => toggleTask(t.id, false))).ok).toBe(true);
    expect(await 审计数(t.id)).toBe(2);
  });

  it("状态没变也照样拦：别人的、没业务角色的回不成；删掉的回「已删除」那句", async () => {
    const t = await 建待办(客户.甲的, 人.销售甲);
    await raw.task.update({ where: { id: t.id }, data: { done: true } });
    expect((await 作为("销售乙", () => toggleTask(t.id, true))).ok).toBe(false);
    expect((await 作为("没角色", () => toggleTask(t.id, true))).ok).toBe(false);
    await raw.task.delete({ where: { id: t.id } });
    expect((await 作为("销售甲", () => toggleTask(t.id, true))).ok).toBe(false);
  });
});

describe("取首页待办", () => {
  async function 量(人名: 谁, 相关?: string[]) {
    await 等日志齐(raw, 临时.句);
    临时.句.length = 0;
    const 回 = await 作为(人名, () => 取首页待办(相关));
    await 等日志齐(raw, 临时.句);
    return { 回, 句数: 临时.句.length };
  }

  it("名下几千条：只回最早到期的 50 条、总数另查，查库次数不随条数涨", async () => {
    await 建待办(客户.甲的, 人.销售甲, "少量待办");
    await 建计划(客户.甲的, 人.销售甲, "少量计划");
    await 建待办(客户.公海, 人.销售甲, "公海里的"); // 两边都带公海的条目，查库次数才可比
    const 少 = await 量("销售甲");
    expect(少.回.项).toHaveLength(3);
    expect(少.回.总数).toBe(3);

    const 客户们 = [客户.甲的, 客户.乙的, 客户.丙的, 客户.公海];
    await raw.task.createMany({ data: Array.from({ length: 2000 }, (_, i) => ({ title: `待办${i}`, customerId: 客户们[i % 4], ownerId: 人.销售甲, dueAt: i % 5 ? 过(2 + i / 1000) : null })) });
    await raw.followPlan.createMany({ data: Array.from({ length: 1000 }, (_, i) => ({ subject: `计划${i}`, plannedAt: 过(3 + i / 1000), method: "电话", customerId: 客户们[i % 4], ownerId: 人.销售甲 })) });
    await 建待办(客户.丙的, 人.销售甲, "最早那条", 过(-30));
    await 建计划(客户.丙的, 人.销售甲, "次早那条", 过(-20));
    const 多 = await 量("销售甲");
    expect(多.回.项).toHaveLength(50);
    expect(多.回.总数).toBe(3005);
    expect(多.回.项.slice(0, 2).map((x) => x.标题)).toEqual(["最早那条", "次早那条"]);
    expect(多.回.项[0].状态).toBe("逾期");
    expect(多.回.项.some((x) => x.时间 === null), "没排时间的排最后，挤不进前 50").toBe(false);
    expect(多.句数).toBeLessThanOrEqual(少.句数);
  }, 60_000);

  it("逾期超过 50 条时，今天到期的照样带回来（和最早那批去重）", async () => {
    await raw.task.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ title: `逾期${i}`, customerId: 客户.甲的, ownerId: 人.销售甲, dueAt: 过(-2 - i / 1000) })) });
    await 建待办(客户.甲的, 人.销售甲, "今天一", 过(0));
    await 建待办(客户.甲的, 人.销售甲, "今天二", 过(0));
    await 建计划(客户.甲的, 人.销售甲, "今天三", 过(0));
    const { 回 } = await 量("销售甲", [客户.甲的]);
    expect(回.项.filter((x) => x.状态 === "今天").map((x) => x.标题).sort()).toEqual(["今天一", "今天三", "今天二"].sort());
    expect(回.到期).toEqual({ 逾期: 60, 今天: 3 });
    expect(new Set(回.项.map((x) => x.id)).size).toBe(回.项.length);
  });

  it("本次对话相关客户的条目排在 50 名外也带回来（只取本人的）", async () => {
    await raw.task.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ title: `待办${i}`, customerId: 客户.甲的, ownerId: 人.销售甲, dueAt: 过(2 + i / 1000) })) });
    await 建待办(客户.乙的, 人.销售甲, "相关的远期", 过(90));
    await 建待办(客户.乙的, 人.销售乙, "别人的", 过(90));
    const { 回 } = await 量("销售甲", [客户.乙的]);
    expect(回.项.filter((x) => x.customerId === 客户.乙的).map((x) => x.标题)).toEqual(["相关的远期"]);
    expect(回.项).toHaveLength(51);
    expect(回.总数).toBe(61);
  });

  it("批量判出的能勾和 本人勾完成挡 一个结果", async () => {
    for (const [名, id] of Object.entries(人)) {
      for (const c of Object.values(客户)) await 建待办(c, id, `${名}-${c}`);
    }
    let 看过 = 0;
    for (const 名 of ["销售甲", "组长", "老板", "没角色"] as const) {
      const { 项 } = await 作为(名, () => 取首页待办());
      for (const x of 项) {
        const 挡 = await 作为(名, () => 本人勾完成挡({ id: 人[名], role: 名 === "没角色" ? "ADMIN" : "SALES" } as Parameters<typeof 本人勾完成挡>[0], x.customerId, 人[名]));
        expect({ 名, 客户: x.客户, 能勾: x.能勾 }).toEqual({ 名, 客户: x.客户, 能勾: !挡 });
        看过++;
      }
    }
    expect(看过).toBeGreaterThanOrEqual(12);
  });
});

it("红字用的到期数只数计划和待办，不含项目下一步", async () => {
  await 建待办(客户.甲的, 人.销售甲, "今天没有逾期", 过(3));
  await raw.project.create({ data: { name: "逾期项目", customerId: 客户.甲的, ownerId: 人.销售甲, creatorId: 人.销售甲, nextStepAt: 过(-3) } });
  const 全 = await 作为("销售甲", () => 数提醒(人.销售甲));
  expect(全.逾期).toBe(1);
  expect(await 作为("销售甲", () => 数本人到期(人.销售甲))).toEqual({ 逾期: 0, 今天: 0 });
});
