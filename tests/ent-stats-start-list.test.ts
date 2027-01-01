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
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 仅记录用来源, 历史分析来源 } from "@/lib/project-core/system-created";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 统计起算key, 带统计起算 } from "@/lib/biz-core/stats-start";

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
  return (await 以谁的身份(老板, () => 读项目列表({ id: 老板, name: "老板", role: "ADMIN" } as never, sp, 公海超时收回, 阶段))).总数;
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
  it("没设起算日也要对得上：按人「线索」格不列待认领、仅记录用；「新线索」卡列待认领、不列仅记录用（T-1797）", async () => {
    await 建({ name: "待认领线索", importTodo: "待认领" });
    await 建({ name: "仅记录用线索", source: 仅记录用来源, node: "潜客培育" });
    await 建({ name: "领走的历史分析", source: 历史分析来源 }); // 两格都数，名单也都要列
    const 现 = await 项目现在("CNY");
    const 行 = 现.按人.find((r) => r.id === 老板)!;
    expect([行.线索, 行.待认领]).toEqual([3, 1]);
    expect(await 列表数({ ownerId: 老板, stat: "2", open: "1" }, "线索")).toBe(行.线索);
    expect(现.阶段.find((x) => x.phase === "线索")?.count).toBe(4);
    expect(await 列表数({ stat: "3", open: "1" }, "线索")).toBe(4);
    // 不带口径的名单两样都列：就是原来对不上的那个数
    expect(await 列表数({ open: "1" }, "线索")).toBe(5);
  });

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

describe("数据页卡片的数 = 点进去的名单条数（4 种差异，编造库）", () => {
  const 起后 = new Date(当天.getTime() + 3_600_000);
  /** 数据页同一口径的名单：地址栏 = 卡片链接上的参数（ss=1、open=1，商机 / 订单带 phase，按人带 ownerId） */
  const 名单 = (sp: Record<string, string>, 阶段?: "线索") => 列表数({ ss: "1", open: "1", ...sp }, 阶段);

  it("在跟项目：数据页数的是没结局的，名单带 open=1 不再多出已结束的（差异一）", async () => {
    await 启用();
    await 建({ name: "起后订单已成交", createdAt: 起后, phase: "订单", node: "交付", result: "成功交付", closedAt: 起后 });
    await 建({ name: "起后商机进行中", createdAt: 起后, phase: "商机", node: "方案报价" });
    const 在跟 = (await 复盘概况of(undefined, { id: 老板, role: "ADMIN" } as never, "CNY")).概况.在跟;
    expect(在跟).toBe(2);
    expect(await 名单({})).toBe(在跟);
    // 不带 open（旧链接）会把已结束的也列出来，这就是 3704 上多出的那十几条
    expect(await 列表数({ ss: "1" })).toBeGreaterThan(在跟);
  });

  it("新线索：只数线索阶段没结局的；不进统计的（仅记录用、历史导入隐藏）名单也不列（差异二）", async () => {
    await 启用();
    await 建({ name: "起后仅记录用", createdAt: 起后, node: "潜客培育", source: "record-only" });
    await 建({ name: "起后历史导入隐藏", createdAt: 起后, historyHideAt: 起后 });
    await 建({ name: "起后历史分析领走在推", createdAt: 起后, source: "history-analysis" });
    const 现 = await 项目现在("CNY");
    const 线索数 = 现.阶段.find((x) => x.phase === "线索")?.count ?? 0;
    expect(线索数).toBe(2); // 当天建进行中 + 历史分析领走在推
    expect(await 名单({}, "线索")).toBe(线索数);
  });

  it("商机阶段、订单阶段：数 = 带 phase 的名单（原来两张卡都落到全部在跟）（差异三）", async () => {
    await 启用();
    await 建({ name: "起后商机甲", createdAt: 起后, phase: "商机", node: "方案报价" });
    await 建({ name: "起后商机乙", createdAt: 起后, phase: "商机", node: "方案报价" });
    await 建({ name: "起后订单甲", createdAt: 起后, phase: "订单", node: "合同签订" });
    const 现 = await 项目现在("CNY");
    const 段 = (p: string) => 现.阶段.find((x) => x.phase === p)?.count ?? 0;
    expect([段("商机"), 段("订单")]).toEqual([2, 1]);
    expect(await 名单({ phase: "商机" })).toBe(2);
    expect(await 名单({ phase: "订单" })).toBe(1);
    expect(await 名单({})).toBe(段("线索") + 2 + 1);
  });

  it("按人线索：待认领的不算在那个人头上，名单也不列（差异四）", async () => {
    await 启用();
    await 建({ name: "起后正常线索", createdAt: 起后 });
    await 建({ name: "起后待认领线索", createdAt: 起后, importTodo: "待认领" });
    const 现 = await 项目现在("CNY");
    const 行 = 现.按人.find((r) => r.id === 老板)!;
    // 当天建进行中 + 起后正常线索；待认领那条单列「待认领」
    expect(行.线索).toBe(2);
    expect(行.待认领).toBe(1);
    expect(await 名单({ ownerId: 老板 }, "线索")).toBe(行.线索);
    // 不按人看时待认领照列（阶段卡的数含它）
    const 线索卡 = 现.阶段.find((x) => x.phase === "线索")?.count ?? 0;
    expect(await 名单({}, "线索")).toBe(线索卡);
    // 「看谁」只选一个人时，「新线索」卡的链接会补上 ownerId：卡含待认领，名单也要列（T-1797）
    expect(await 名单({ ownerId: 老板, stat: "3" }, "线索")).toBe(线索卡);
  });
});

