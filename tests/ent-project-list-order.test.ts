/**
 * 项目列表默认序（T-1761）：新建的在前、再按编号，同客户列表。记沟通、改下一步、改进程（都会动 updatedAt）那条留在原位。
 * 看板列里仍是最近改过在前。时间都是相对现在算的，不写日期
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管理", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表, 测试用设客户名单一次取全线 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

const 总 = 45;
// 固定时钟（过去的时间戳，只用于排先后）：库里默认填的建立时间走真实时钟、一定比它晚，「新建的在最前」才成立
const 现在 = 1_700_000_000_000;
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(现在);
let 改钟 = 现在;
const 客: string[] = [];
type 参 = Parameters<typeof 读项目列表>;
const 读 = (sp: 参[1], 只看?: "线索", 看板?: 参[4]) => 以谁的身份(mocks.user.id, () => 读项目列表(mocks.user, sp, 公海超时收回, 只看, 看板));
const 名们 = async (sp: Record<string, string> = {}, 只看?: "线索") => (await 读({ pageSize: "100", ...sp }, 只看)).行.map((r) => r.name);
/** 记沟通 / 改下一步 / 改进程落到项目行上的改动：updatedAt 跟着变 */
const 改 = (name: string, data: object = { nextStepText: "回电" }) => prisma.project.updateMany({ where: { name }, data: { ...data, updatedAt: new Date((改钟 += 1000)) } });
const 名 = (i: number) => `项目${String(i).padStart(2, "0")}`;
/** 建得越晚越靠前 */
const 应序 = Array.from({ length: 总 }, (_, i) => 名(总 - 1 - i));

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const id = (await prisma.user.create({ data: { email: "a@t", name: "总管理", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole: "director" } });
  mocks.user.id = id;
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  忘掉企业版范围();
  for (let i = 0; i < 总; i++) {
    客.push((await prisma.customer.create({ data: { name: `客${i}`, phone: "", salesOwnerId: id } })).id);
    await prisma.project.create({
      data: {
        id: `p${名(i).slice(2)}`, name: 名(i), customerId: 客[i], ownerId: id, creatorId: id, phase: "线索", node: "潜客培育", amount: i, currency: "CNY",
        expectedDealAt: i % 3 === 0 ? null : new Date(现在 + 30 * 86400_000), createdAt: new Date(现在 - (总 - i) * 3600_000), updatedAt: new Date(现在 - (总 - i) * 3600_000),
      },
    });
  }
  await 读({});
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  忘掉企业版范围();
  await prisma.$disconnect();
});

describe("默认序不跟着改动跳", () => {
  it("第 15 条记沟通、改下一步、改进程后仍在第 15 条；新线索页同", async () => {
    expect(await 名们()).toEqual(应序);
    const 第15 = 应序[14];
    for (const data of [{}, { nextStepAt: new Date(现在 + 86400_000), nextStepText: "回电" }, { node: "线索验证" }]) {
      await 改(第15, data);
      expect((await 名们())[14]).toBe(第15);
      expect((await 名们({}, "线索"))[14]).toBe(第15);
    }
  });

  it("翻页不重不漏；同一时刻建的按编号，改过也不动", async () => {
    const 同时 = new Date(现在 - 100 * 3600_000);
    await prisma.project.updateMany({ where: { name: { in: [名(3), 名(4), 名(5), 名(6)] } }, data: { createdAt: 同时, updatedAt: 同时 } });
    await 改(名(4));
    const 行: string[] = [];
    for (let p = 1; p <= 5; p++) 行.push(...(await 读({ page: String(p), pageSize: "10" })).行.map((r) => r.name));
    expect(new Set(行).size).toBe(总);
    expect(行).toEqual([...应序.filter((n) => ![名(3), 名(4), 名(5), 名(6)].includes(n)), 名(6), 名(5), 名(4), 名(3)]);
  });

  it("点表头再点回默认：预计成交同一天的按默认序，改过也不动；建立时间照旧", async () => {
    await 改(名(10));
    const 默认 = await 名们();
    const 有日 = (n: string) => Number(n.slice(2)) % 3 !== 0;
    for (const sort of ["deal-asc", "deal-desc"]) expect(await 名们({ sort })).toEqual([...默认.filter(有日), ...默认.filter((n) => !有日(n))]);
    expect(await 名们({ sort: "created-desc" })).toEqual(默认);
    expect(await 名们({ sort: "created-asc" })).toEqual([...默认].reverse());
    expect(await 名们({ sort: "" })).toEqual(默认);
  });

  it("新建一条在最前", async () => {
    await prisma.project.create({ data: { name: "新建的", customerId: 客[0], ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "线索", node: "潜客培育" } });
    try {
      await 改(名(0));
      expect((await 名们())[0]).toBe("新建的");
    } finally {
      await prisma.project.deleteMany({ where: { name: "新建的" } });
    }
  });

  it("看板列里仍是最近改过在前，带着的列表页按默认序（分列各取、一次取全两条路）", async () => {
    await 改(名(1), { nextStepText: "看板" });
    const 列表 = await 名们();
    const 客户条件 = { id: { in: 客 } };
    for (const 线 of [2000, 0]) {
      测试用设客户名单一次取全线(线);
      try {
        const d = await 读({ pageSize: "100", 客户: 客户条件 }, undefined, { 每列: true, 要列表页: true });
        expect(d.行.map((r) => r.name)).toEqual(列表);
        const 列 = Object.values(d.每列!).find((x) => x.length)!;
        expect(列[0].name).toBe(名(1));
        const 时 = 列.map((r) => r.updatedAt);
        expect(时.length).toBeGreaterThan(1);
        if (时.every(Boolean)) expect(时).toEqual([...时].sort().reverse());
      } finally {
        测试用设客户名单一次取全线(2000);
      }
    }
  });

  it("默认序的查询走 createdAt 索引", async () => {
    const 计划 = await prisma.$queryRawUnsafe<{ detail: string }[]>('EXPLAIN QUERY PLAN SELECT id FROM "Project" WHERE "deletedAt" IS NULL ORDER BY "createdAt" DESC, id DESC LIMIT 20');
    expect(计划.map((x) => x.detail).join(";")).toMatch(/Project_createdAt_idx|Project_deletedAt_idx/);
  });
});
