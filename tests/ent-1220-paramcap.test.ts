/**
 * 1220A T-0432：SQL 参数上限（P2029）筛查后改的两处，过千也不报错、结果和小批一致。名字、号码全是编造的，时刻用固定注入的时钟。
 *   - 待分配看得到的（lib/project/list.ts）：受限身份下 where 里带 not 的列表条件 + 顶层 id in 过千 → 改分段查
 *   - 撤销公海（customers/pool-actions.ts 撤回连带项目）：id in + customerId in + pooledAt not null 同一句，过千 → 改分段查
 * 筛查清单见 T-0432-清单.md；其余站点按「上界不会过 999」记理由、不改
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 待分配看得到的 } from "@/lib/project/list";
import { 撤销公海 } from "@/app/(app)/customers/pool-actions";

afterAll(() => prisma.$disconnect());
const N = 1010; // 过 999 的参数上限就够；再多只是慢，检查机上撤销那笔事务会超 15 秒
const 号 = (p: string, i: number) => `${p}-${String(i).padStart(5, "0")}`;
const 固定现在 = new Date(1_800_000_000_000);

let 总管: string, 甲: string;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null = null) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return u.id;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  总管 = await 造人("dir", "ADMIN", "director");
  甲 = await 造人("jia", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  mocks.user = { id: 总管, name: "dir", email: "dir@x", role: "ADMIN", title: "", avatar: null };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("待分配看得到的：候选项目过千", () => {
  it("过千条待分配线索：总管理数得到全部，和只有 5 条时同口径；不报错", async () => {
    await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号("c", i), name: `客${i}`, phone: "", salesOwnerId: 甲 })) });
    await prisma.project.createMany({
      data: Array.from({ length: N }, (_, i) => ({
        id: 号("p", i), name: `线${i}`, customerId: 号("c", i), ownerId: 甲, creatorId: 总管, phase: "线索", node: "潜客培育",
        bizLine: "内贸", flowLine: "内贸", awaitAssignAt: 固定现在,
      })),
    });
    const 全 = Array.from({ length: N }, (_, i) => 号("p", i));
    const 小 = await 待分配看得到的([总管], 全.slice(0, 5));
    expect(小.get(总管) ?? [], "小批：5 条候选应数得到 5 条").toHaveLength(5);
    const 大 = await 待分配看得到的([总管], 全);
    expect(大.get(总管) ?? [], "候选应全数得到").toHaveLength(N);
    expect(new Set(大.get(总管))).toEqual(new Set(全));
  }, 120_000);
});

describe("撤销公海：连带项目过千", () => {
  it("放进公海过千位、各带 1 个进项目公海的项目：撤销全部还回原负责人，不报错", async () => {
    // 撤销时限按 Date.now() 判：固定时钟，放进公海后 1 分钟
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(固定现在.getTime() + 60_000));
    const at = 固定现在;
    await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号("c", i), name: `客${i}`, phone: "", salesOwnerId: 总管 })) });
    await prisma.project.createMany({
      data: Array.from({ length: N }, (_, i) => ({
        id: 号("p", i), name: `线${i}`, customerId: 号("c", i), ownerId: 总管, creatorId: 甲, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", pooledAt: at,
      })),
    });
    await prisma.customerPool.createMany({ data: Array.from({ length: N }, (_, i) => ({ customerId: 号("c", i), userId: 总管, at })) });
    await prisma.projectNodeLog.createMany({
      data: Array.from({ length: N }, (_, i) => ({ projectId: 号("p", i), kind: "pool-release", userId: 总管, fromOwnerId: 甲, toPhase: "线索", toNode: "潜客培育", at })),
    });
    const 原 = Array.from({ length: N }, (_, i) => ({ id: 号("c", i), 值: "" }));
    const 项目ids = Array.from({ length: N }, (_, i) => 号("p", i));
    const r = await 撤销公海("放进", 原, undefined, undefined, 项目ids);
    expect(r.ok, `撤销应成功：${JSON.stringify(r)}`).toBe(true);
    expect(await prisma.project.count({ where: { pooledAt: null, ownerId: 甲 } }), "连带项目都应还给原负责人").toBe(N);
  }, 180_000);
});
