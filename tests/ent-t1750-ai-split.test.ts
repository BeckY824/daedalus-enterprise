// T-1750（Even E-1745）：麦麦查「提成分配」和提成卡一致：没固定的单上离职组员那行不给；已固定的、市场成员照旧
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 查人 = vi.hoisted(() => ({ 次: 0 }));
vi.mock("@/lib/project/commission-left", async (原) => {
  const 真 = await 原<typeof import("@/lib/project/commission-left")>();
  return { ...真, 去掉离职组员: (...a: Parameters<typeof 真.去掉离职组员>) => { 查人.次++; return 真.去掉离职组员(...a); } };
});
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
import { 都等齐, 是连接探测 } from "./query-log";
import { 读组织 } from "@/lib/enterprise/org";
import { 固定实际提成, 读项目提成 } from "@/lib/project/commission-db";
import { 移出组员 } from "@/lib/project/db";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清能力缓存 } from "@/lib/capability-store";
import { 钱表收到项目 } from "@/lib/agent/commission-unfixed";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

// 固定时钟（只假 Date）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

let 老板 = "", 长 = "", 员 = "", 运 = "", 客户 = "";
const 建单 = async (name: string) => {
  const id = (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 长, creatorId: 长, phase: "订单", node: "首款支付", amount: 120000 } })).id;
  await prisma.projectMember.createMany({ data: [员, 运].map((userId) => ({ projectId: id, userId, inviteStatus: "JOINED" })) });
  await prisma.entCommission.create({ data: { projectId: id, basePrice: 100000 } });
  await prisma.entCommissionSplit.createMany({ data: [{ projectId: id, userId: 员, percent: 25, setById: 长 }, { projectId: id, userId: 运, percent: 10, setById: 长 }] });
  return id;
};
const 停 = (id: string) => prisma.user.update({ where: { id }, data: { active: false } });
const 问行 = async () => {
  忘掉企业版范围();
  const r = await 以谁的身份(老板, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成分配" }, { userId: 老板, userName: "老板", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as { data: { 结果?: Record<string, unknown>[] } };
  return r.data.结果 ?? [];
};
const 问分配 = async () => (await 问行()).map((x) => x["成员"]).sort();
/** 麦麦答的 [成员, 比例] */
const 麦麦份 = async () => (await 问行()).map((x) => [x["成员"], x["分配比例"]]).sort();
/** 提成卡上组员（不含负责人）分到的 [成员, 比例] */
const 卡份 = async (id: string) => {
  忘掉企业版范围();
  const p = await prisma.project.findUniqueOrThrow({ where: { id } });
  const 在组 = (await prisma.projectMember.findMany({ where: { projectId: id, inviteStatus: "JOINED" } })).map((m) => m.userId);
  const 名 = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 卡 = await 读项目提成({ id: 老板, name: "编老板", email: "编老板", role: "SALES" }, p, 在组, await 读组织(), (x) => 名.get(x) ?? x, prisma);
  return 卡!.每人.filter((x) => !x.组长).map((x) => [名.get(x.userId), x.比例]).sort();
};
const 移出 = async (id: string, userId: string) => {
  const m = await prisma.projectMember.findFirstOrThrow({ where: { projectId: id, userId } });
  expect(await 移出组员({ id: 长, name: "编长", email: "编长", role: "SALES" }, m.id)).toMatchObject({ ok: true });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 建 = async (name: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email: name, name, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 建("编老板", "director"); 长 = await 建("编长", "sales"); 员 = await 建("编员", "sales"); 运 = await 建("编运", "channel_ops");
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 长 } })).id;
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

describe("T-1750 麦麦查提成分配", () => {
  it("没固定时停用组员：查不到 TA，市场成员照样有", async () => {
    await 建单("编一期");
    expect(await 问分配()).toEqual(["编员", "编运"]);
    await 停(员); await 停(运);
    expect(await 问分配()).toEqual(["编运"]);
  });
  it("已固定后停用：照样有；同一人在没固定的单上不给", async () => {
    const 定 = await 建单("编已固定");
    expect(await prisma.$transaction((tx) => 固定实际提成(tx, 定, new Date(Date.now() - 3_600_000)))).toBe(true);
    await 建单("编没固定");
    await 停(员);
    expect(await 问分配()).toEqual(["编员", "编运", "编运"]);
  });
  it("一次问 20 个项目：查离职只查一回", async () => {
    for (let i = 0; i < 20; i++) await 建单(`编${i}`);
    await 停(员);
    忘掉企业版范围(); 查人.次 = 0;
    const 圈 = await 以谁的身份(老板, () => 钱表收到项目(老板, true));
    expect(圈.不出的分行).toHaveLength(20);
    expect(查人.次).toBe(1);
  });
  it("没固定时把组员移出项目组：两边都没有 TA", async () => {
    const id = await 建单("编一期");
    await 移出(id, 员);
    expect(await 卡份(id)).toEqual([["编运", 10]]);
    expect(await 麦麦份()).toEqual([["编运", 10]]);
  });
  it("没固定时项目转给这位组员：两边比例一样", async () => {
    const id = await 建单("编一期");
    await prisma.project.update({ where: { id }, data: { ownerId: 员 } });
    expect(await 卡份(id)).toEqual([["编运", 10]]);
    expect(await 麦麦份()).toEqual([["编运", 10]]);
  });
  it("已固定没快照的老单移出组员：两边都没有 TA", async () => {
    const id = await 建单("编老单");
    expect(await prisma.$transaction((tx) => 固定实际提成(tx, id, new Date(Date.now() - 3_600_000)))).toBe(true);
    await prisma.entCommission.update({ where: { projectId: id }, data: { fixedShares: null } });
    await 移出(id, 员);
    expect(await 卡份(id)).toEqual([["编运", 10]]);
    expect(await 麦麦份()).toEqual([["编运", 10]]);
  });
  it("已固定有快照：移出组员后两边照旧", async () => {
    const id = await 建单("编快照");
    expect(await prisma.$transaction((tx) => 固定实际提成(tx, id, new Date(Date.now() - 3_600_000)))).toBe(true);
    await 移出(id, 员);
    expect(await 卡份(id)).toEqual([["编员", 25], ["编运", 10]]);
    expect(await 麦麦份()).toEqual([["编员", 25], ["编运", 10]]);
  });
  it("一次问 20 个项目：查询条数和问 1 个一样", async () => {
    const 数 = async () => {
      忘掉企业版范围(); invalidateSettingsCache(); 清能力缓存();
      记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句.length = 0;
      await 以谁的身份(老板, () => 钱表收到项目(老板, true));
      await 都等齐(记.们, 记.句); 记.开 = false;
      return 记.句.length;
    };
    await 停((await prisma.user.create({ data: { email: "编走", name: "编走", title: "", role: "SALES", password: "x" } })).id);
    await 建单("编0");
    await 数();
    const 一个 = await 数();
    for (let i = 1; i < 20; i++) await 建单(`编${i}`);
    expect(await 数()).toBe(一个);
  });
});
