/**
 * X³ 读项目进程按批判（T-0727）：查询句数不随项目数涨；批量判的结果和项目页逐个判（读项目详情）一样；
 * 最近记过的 8 个项目本人全看不到时，第 9 个起看得到的照给。数据全是编造的。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

// 数 SQL（同 tests/ent-board-per-column.test.ts）
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 注入授权读取 } from "@/lib/capability";
import { X读进程 } from "@/lib/agent/process-notes";
import { 批读进程 } from "@/app/(app)/projects/[id]/load-process";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 代某人跑, type SessionUser } from "@/lib/auth";

const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } as never }));
const 基 = Date.now();
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(基); // 注入的钟：整份固定在这一刻
const 人们 = { sales: "sales", ops: "channel_ops", boss: "sales_mgr", other: "sales", mkt: "marketing_mgr" } as const;
type 谁 = keyof typeof 人们;

const 身份 = (id: 谁): SessionUser => ({ id, name: id, email: `${id}@x.com`, role: "SALES", title: "", avatar: null });
const 作为 = <T,>(id: 谁, fn: () => Promise<T>) => { 忘掉企业版范围(); return 以谁的身份(id, () => 代某人跑(身份(id), fn)); };

let 序 = 0;
async function 开项目(o: { 名: string; 归?: 谁; 建?: 谁; 公海?: boolean; 分前?: number; 记的人?: 谁; 客户归?: 谁; 组员?: 谁 }) {
  const 归 = o.归 ?? "sales";
  const i = ++序;
  const c = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: `测试批量公司${i}`, phone: `139000${String(i).padStart(5, "0")}`, salesOwnerId: o.客户归 ?? 归 } });
  const p = await prisma.project.create({ data: { name: o.名, customerId: c.id, ownerId: 归, creatorId: o.建 ?? 归, phase: "商机", node: "明确需求", ...(o.公海 ? { pooledAt: new Date(基 - 86400_000) } : {}) } });
  if (o.组员) await prisma.projectMember.create({ data: { projectId: p.id, userId: o.组员, inviteStatus: "JOINED" } });
  await prisma.entProjectNote.create({ data: { projectId: p.id, ownerId: o.记的人 ?? 归, kind: "准备", content: `${o.名}的进程，回电 13500003333`, node: "明确需求", occurredAt: new Date(基 - (o.分前 ?? i) * 60_000) } });
  return { id: p.id, 名称: o.名 };
}

async function 数句<T>(fn: () => Promise<T>): Promise<{ 句数: number; r: T }> {
  记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
  try { const r = await fn(); await 都等齐(记.们, 记.句); return { 句数: 记.句.length, r }; } finally { 记.开 = false; }
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  for (const id of Object.keys(人们)) await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await prisma.entMember.createMany({ data: Object.entries(人们).map(([userId, bizRole]) => ({ userId, bizRole })) });
  await prisma.entMember.update({ where: { userId: "sales" }, data: { managerId: "boss" } });
  await setSetting("business", { projectMode: true });
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { 还原授权(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe("X³ 读项目进程按批判", () => {
  it("8 个项目总查询不超过 60 句，从 1 个到 8 个基本不涨", async () => {
    const 项: Awaited<ReturnType<typeof 开项目>>[] = [];
    for (let i = 0; i < 8; i++) 项.push(await 开项目({ 名: `项目${i}` }));
    const 量 = (们: typeof 项) => 作为("sales", () => 数句(() => X读进程("sales", 们)));
    await 量(项); // 先热一遍跨请求记住的参考数据
    const 一 = await 量(项.slice(0, 1));
    const 八 = await 量(项);
    console.log(`查询句数 1 个项目 ${一.句数}，8 个项目 ${八.句数}`);
    expect(一.r!.条数).toBe(1);
    expect(八.r!.条数).toBe(8);
    expect(八.句数).toBeLessThanOrEqual(60);
    expect(八.句数 - 一.句数).toBeLessThanOrEqual(3);
  });

  it("销售、渠道运营、上级、没关系的同事、市场：各种项目批量判和逐个判完全一样", async () => {
    const 项 = [
      await 开项目({ 名: "销售的项目" }),
      await 开项目({ 名: "渠道运营的项目", 归: "ops" }),
      await 开项目({ 名: "上级的项目", 归: "boss" }),
      await 开项目({ 名: "同事的项目", 归: "other" }),
      await 开项目({ 名: "公海打码项目", 归: "other", 公海: true }),
      await 开项目({ 名: "市场建给销售的", 归: "sales", 建: "mkt" }),
      await 开项目({ 名: "组员项目", 归: "other", 组员: "sales" }),
      await 开项目({ 名: "客户归别人", 归: "sales", 客户归: "other" }),
    ];
    const 给了 = new Set<number>();
    for (const 人 of Object.keys(人们) as 谁[]) {
      const 批 = await 作为(人, () => 批读进程(身份(人), 项.map((p) => p.id)));
      for (const p of 项) {
        const r = await 作为(人, () => 读项目详情(身份(人), p.id, { 不取留痕: true }));
        const 单 = (r.种 === "有" ? r.props.p.进程们 ?? [] : []).map(({ 可改到: _, ...x }) => x);
        expect({ 人, 项目: p.名称, 进程: 批.get(p.id) ?? [] }).toEqual({ 人, 项目: p.名称, 进程: 单 });
      }
      给了.add(批.size);
    }
    // 对照不是空对空：各人看到的个数有多有少
    expect(Math.max(...给了)).toBeGreaterThanOrEqual(3);
    expect(Math.min(...给了)).toBeLessThan(项.length);
  });

  it("最近记过的 8 个项目本人全看不到，第 9 个起看得到的照给", async () => {
    const 项: Awaited<ReturnType<typeof 开项目>>[] = [];
    for (let i = 1; i <= 8; i++) 项.push(await 开项目({ 名: `看不到的${i}`, 归: "other", 分前: i }));
    项.push(await 开项目({ 名: "看得到的", 分前: 100 }));
    const r = await 作为("sales", () => X读进程("sales", 项));
    expect(r).toMatchObject({ 条数: 1, 话: "共 1 条" });
    expect(r!.记录.map((x) => x.项目)).toEqual(["看得到的"]);
  });
});
