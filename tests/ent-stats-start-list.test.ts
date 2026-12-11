/**
 * 数据核算起始时间（E-1194）：数据页点数字进名单，名单和数字用同一个起算条件（统计起算条件）。
 * 钉的是：启用后（地址栏带 ss=1，数据页在启用时给所有名单链接带上）项目名单条数 = 数据页那几个数相加；
 * 没带 ss 的名单页不套（项目页平常看全量）；没启用时带了 ss 也不加条件；公海「进行中」名单条数 = 数据页「公海」数。
 * 全程用固定的远期年份（由数字拼）和注入的起算日，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 项目现在 } from "../src/app/(app)/overview/project-stats";
import { 复盘概况of } from "@/lib/project/review-extras-db";
import { 统计起算key, 带统计起算 } from "@/lib/enterprise/stats-start";

const 年 = 2099;
const 起算日 = `${年}-03-10`;
/** 起算日北京 00:00 前后各 1 秒 */
const 前 = new Date(Date.UTC(年, 2, 9, 15, 59, 59));
const 当天 = new Date(Date.UTC(年, 2, 9, 16, 0, 0));
let 老板: string, 客户: string;

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户, creatorId: 老板, ownerId: 老板, phase: "线索", node: "线索验证", currency: "CNY", ...o } as never });
}
const 列表数 = async (sp: Record<string, string>, 阶段?: "线索") => {
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
  return (await 以谁的身份(老板, () => 读项目列表({ id: 老板, name: "老板", role: "ADMIN" } as never, sp, 阶段))).总数;
};
const 公海名单数 = async (ss: string) => {
  const r = await 以谁的身份(老板, () => 读公海页({ id: 老板, name: "老板", role: "ADMIN" }, {}, 1, 100, { open: "1", ...(ss ? { ss } : {}) }));
  return r.总数;
};
const 启用 = async () => { await setSetting(统计起算key, 起算日); invalidateSettingsCache(); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  客户 = (await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 老板 } })).id;
  await 建({ name: "前建进行中", createdAt: 前 });
  await 建({ name: "当天建进行中", createdAt: 当天 });
  await 建({ name: "前建已流失", createdAt: 前, result: "线索流失", closedAt: 当天 });
  await 建({ name: "后建已流失", createdAt: new Date(当天.getTime() + 86_400_000), result: "线索流失", closedAt: 当天 });
  await 建({ name: "前建公海", createdAt: 前, pooledAt: 当天 });
  await 建({ name: "后建公海", createdAt: 当天, pooledAt: 当天 });
});
afterAll(async () => void (await prisma.$disconnect()));

describe("数据页的数 = 名单条数（同一个起算条件）", () => {
  it("带统计起算的链接：没启用原样；启用后加 ss=1", () => {
    expect(带统计起算("/projects", false)).toBe("/projects");
    expect(带统计起算("/projects?ownerId=a", true)).toBe("/projects?ownerId=a&ss=1");
    expect(带统计起算("/pool?open=1", true)).toBe("/pool?open=1&ss=1");
  });

  it("启用后：项目名单带 ss=1 = 起始时间之后建档的（含结局的）条数；不带 ss 仍是全量", async () => {
    await 启用();
    // 项目页平常不列公海里的（在公海页看），所以六个里列出四个；起始时间之后的两个
    expect(await 列表数({ ss: "1" })).toBe(2);
    expect(await 列表数({})).toBe(4);
    expect(await 列表数({ ss: "1" }, "线索")).toBe(2);
  });

  it("数据页数字相加 = 名单条数：在跟 + 结局 = 项目名单（公海的数在公海页名单）", async () => {
    await 启用();
    const 现 = await 项目现在("CNY");
    const 在跟 = (await 复盘概况of(undefined, { id: 老板, role: "ADMIN" } as never, "CNY")).概况.在跟;
    const 结局 = 现.结局.reduce((s, r) => s + r.count, 0);
    expect(在跟).toBe(1);
    expect(结局).toBe(1);
    expect(现.公海).toBe(1);
    expect(await 列表数({ ss: "1" })).toBe(在跟 + 结局);
  });

  it("没启用：带了 ss=1 也不加条件，和不带一样", async () => {
    expect(await 列表数({ ss: "1" })).toBe(4);
    expect(await 列表数({})).toBe(4);
  });

  it("公海页「进行中」名单：带 ss=1 的条数 = 数据页「公海」数；不带仍是全部公海项目", async () => {
    await 启用();
    const 现 = await 项目现在("CNY");
    expect(await 公海名单数("1")).toBe(现.公海);
    expect(await 公海名单数("")).toBe(2);
  });
});
