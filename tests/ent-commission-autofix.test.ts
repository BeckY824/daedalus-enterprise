/**
 * T-0689 配比例时自动补固定（Even E-1481 第 2 点选 A，E-1482 / E-1486 照办）：
 * 配好某人的结算金额比例那一刻，把他名下「已确认、还在待配比例」的订单项目在同一事务里补固定；写入口在服务端（改按人提成比例），不论谁配都触发。
 * 在途：已固定的（手工固定、已更正的）一分不动；没确认 / 公海 / 已删 / 异常 / 线下结清的照旧不固定；别人名下的不碰。
 * 两人同时配：写事务串行，后写的比例留在设置里、先写的当场固定的行不改、不会固定第二次。
 * 「财务管理」造数直接写已确认的结算三列；不写死日历日期，时间用 new Date(0)。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";

const 键 = "entCommissionRatesByUser";
const 补固定动作 = "commission-autofix";
let 甲: string, 乙: string, 丙: string, 丁: string, 客户id: string;

const 开关 = async (选: boolean, 隐: boolean) => {
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", 选 ? true : undefined);
  await 写能力开关("settle-base-off", 隐 ? true : undefined);
};
const 设按人 = async (v: Record<string, unknown>) => {
  await prisma.setting.upsert({ where: { key: 键 }, update: { value: JSON.stringify(v) }, create: { key: 键, value: JSON.stringify(v) } });
  invalidateSettingsCache();
};
const 读按人 = async () => JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value) as Record<string, Record<string, unknown>>;
const 配 = (uid: string, 比例: number | null, 口径: "结算金额" | "底价" | null = "结算金额") =>
  改按人提成比例({ [uid]: { 底价比例: null, 溢价比例: null, 口径, 结算金额比例: 比例 } });
const 建订单 = async (负责人: string, 额外: Record<string, unknown> = {}, 结算: number | null = 200000) =>
  (await prisma.project.create({
    data: {
      name: "订单项目", customerId: 客户id, ownerId: 负责人, creatorId: 负责人, phase: "订单", node: "生产备货", amount: 0,
      ...(结算 == null ? {} : { settleAmount: 结算, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) }),
      ...额外,
    },
  })).id;
const 行 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id } });
const 补日志 = () => prisma.auditLog.findMany({ where: { action: 补固定动作 }, orderBy: { id: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  丁 = (await prisma.user.create({ data: { email: "ding", name: "丁", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales" }, { userId: 丙, bizRole: "sales" }, { userId: 丁, bizRole: "director" }] });
  客户id = (await prisma.customer.create({ data: { name: "客户", phone: "13800000001", salesOwnerId: 乙 } })).id;
  mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
  await 开关(true, false);
});

describe("配比例 → 补固定（入口：设置页 → 改按人提成比例）", () => {
  it("乙选结算金额、配 5%：他名下已确认、待配比例的项目当场固定 10000，记口径 / 比例 / 币种；返回和日志都写明补了几个", async () => {
    const 项目 = await 建订单(乙);
    await 设按人({ [乙]: { 口径: "结算金额" } }); // 先选口径、没配比例 = 待配比例
    const r = await 配(乙, 5);
    expect(r.ok).toBe(true);
    expect(await 行(项目), "期望按 200000 × 5% = 10000 固定").toMatchObject({ fixedMode: "结算金额", fixedRateAmount: 5, fixedDeal: 200000, fixedTotal: 10000, fixedCurrency: "CNY" });
    expect((await 行(项目))?.fixedAt).not.toBeNull();
    const 日志 = await 补日志();
    expect(日志, "每固定一个项目留一条").toHaveLength(1);
    expect(日志[0]).toMatchObject({ userId: 甲, entity: "Project", entityId: 项目 });
    expect(JSON.parse(日志[0].detail ?? "{}")).toMatchObject({ 负责人: 乙, 结算金额比例: 5, 合计: 10000, 成交金额: 200000, 币种: "CNY" });
    expect(日志[0].summary).toContain("订单项目");
    const 设置日志 = await prisma.auditLog.findMany({ where: { entity: "Setting", entityId: 键 } });
    expect(设置日志[0].summary, "设置页那条日志写明顺带补固定了几个").toContain("补固定 1 个");
    expect(JSON.parse(设置日志[0].detail ?? "{}").补固定).toEqual([{ userId: 乙, projectId: 项目, 合计: 10000 }]);
  });

  it("没动过的路径照旧：一步配口径加比例（之前是默认底价口径）也补固定", async () => {
    const 项目 = await 建订单(乙);
    await 配(乙, 4);
    expect((await 行(项目))?.fixedTotal).toBe(8000);
  });

  it("在途：已固定的（配比例前手工 / 老办法固定）一分不动，也不写补固定日志", async () => {
    const 项目 = await 建订单(乙);
    await prisma.entCommission.create({ data: { projectId: 项目, basePrice: 1, fixedAt: new Date(1000), fixedDeal: 200000, fixedBase: 1, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 777 } });
    await 配(乙, 5);
    expect(await 行(项目), "应原样").toMatchObject({ fixedTotal: 777, fixedMode: null, fixedRateAmount: null });
    expect((await 行(项目))?.fixedAt?.getTime()).toBe(1000);
    expect(await 补日志()).toHaveLength(0);
  });

  it("在途：已被总管理更正过的固定行（金额和算式对不上）不动", async () => {
    const 项目 = await 建订单(乙);
    await prisma.entCommission.create({ data: { projectId: 项目, fixedAt: new Date(2000), fixedDeal: 200000, fixedTotal: 12345, fixedMode: "结算金额", fixedRateAmount: 5, fixedCurrency: "CNY" } });
    await 配(乙, 9);
    expect(await 行(项目)).toMatchObject({ fixedTotal: 12345, fixedRateAmount: 5 });
    expect(await 补日志()).toHaveLength(0);
  });

  it("不该固定的照旧不固定：没确认、公海里、已删、异常状态、线下结清 / 待判定；只补乙的，丙名下的不碰", async () => {
    const 没确认 = await 建订单(乙, { settleStatus: "待确认", settleConfirmedAt: null });
    const 公海 = await 建订单(乙, { pooledAt: new Date(0) });
    const 已删 = await 建订单(乙, { deletedAt: new Date(0) });
    const 异常 = await 建订单(乙, { result: "异常状态" });
    const 结清 = await 建订单(乙, { commissionOfflineSettledAt: new Date(0) });
    const 待判 = await 建订单(乙, { commissionOfflinePendingAt: new Date(0) });
    const 商机 = await 建订单(乙, { phase: "商机", node: "初步沟通" });
    const 别人 = await 建订单(丙);
    const 该固定 = await 建订单(乙);
    await 配(乙, 5);
    for (const id of [没确认, 公海, 已删, 异常, 结清, 待判, 商机, 别人]) expect((await 行(id))?.fixedAt ?? null, `项目 ${id} 不该被补固定`).toBeNull();
    expect((await 行(该固定))?.fixedTotal).toBe(10000);
    expect(await 补日志()).toHaveLength(1);
  });

  it("成交金额没填（结算金额 0 / 空）的项目不固定，也不拦配比例本身", async () => {
    const 没金额 = await 建订单(乙, {}, null);
    const r = await 配(乙, 5);
    expect(r.ok).toBe(true);
    expect((await 行(没金额))?.fixedAt ?? null).toBeNull();
    expect((await 读按人())[乙].结算金额比例).toBe(5);
  });

  it("只在「由待配变成配好」时补：5 → 6 改比例、清空比例、没改动，都不补固定", async () => {
    const 项目 = await 建订单(乙);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } }); // 比例早就配了、项目因别的原因还没固定（造数直写）
    await 配(乙, 6);
    expect((await 行(项目))?.fixedAt ?? null, "5 → 6 不是配比例，不补").toBeNull();
    await 配(乙, null);
    expect((await 行(项目))?.fixedAt ?? null).toBeNull();
    await 配(乙, null);
    expect(await 补日志()).toHaveLength(0);
  });

  it("只配了底价 / 溢价比例（口径还是底价）：不补固定", async () => {
    const 项目 = await 建订单(乙);
    await 改按人提成比例({ [乙]: { 底价比例: 3, 溢价比例: 20 } });
    expect((await 行(项目))?.fixedAt ?? null).toBeNull();
  });

  it("T-0745 只交一项：待配的人只改底价不补固定；口径早选好、只交结算金额比例照样补；补完再有旧页面只改底价，比例和固定都不动", async () => {
    const 项目 = await 建订单(乙);
    await 设按人({ [乙]: { 口径: "结算金额" } });
    await 改按人提成比例({ [乙]: { 底价比例: 3 } });
    expect((await 行(项目))?.fixedAt ?? null, "只改底价不该触发").toBeNull();
    await 改按人提成比例({ [乙]: { 结算金额比例: 5 } });
    expect((await 行(项目))?.fixedTotal, "200000 × 5%").toBe(10000);
    const 后来 = await 建订单(乙);
    await 改按人提成比例({ [乙]: { 底价比例: 4 } });
    expect((await 读按人())[乙]).toEqual({ 底价比例: 4, 口径: "结算金额", 结算金额比例: 5 });
    expect((await 行(后来))?.fixedAt ?? null, "比例早就配好、只改底价：不误触发").toBeNull();
    expect(await 补日志()).toHaveLength(1);
  });

  it("开关：每人选结算口径没开（c2 现在就是没开）：配了比例也不固定、日志没有补固定", async () => {
    await 开关(false, false);
    const 项目 = await 建订单(乙);
    await 配(乙, 5);
    expect((await 行(项目))?.fixedAt ?? null).toBeNull();
    expect(await 补日志()).toHaveLength(0);
    expect((await 读按人())[乙].结算金额比例, "比例照存").toBe(5);
  });

  it("开关：隐底价开着不强制口径（T-0696）：没选过口径的乙配了结算金额比例不补固定；乙自己选了结算金额口径再配才补", async () => {
    await 开关(true, true);
    const 项目 = await 建订单(乙);
    await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 结算金额比例: 4 } });
    expect((await 行(项目))?.fixedAt ?? null, "没选口径 = 底价，不补").toBeNull();
    await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 4 } });
    expect((await 行(项目))?.fixedTotal).toBe(8000);
  });

  it("谁配都触发：另一位总管理丁配也补（补固定在服务端写入口，不绑哪个页面）；日志记丁", async () => {
    const 项目 = await 建订单(乙);
    mocks.user = { ...mocks.user, id: 丁, name: "丁", role: "ADMIN" };
    await 配(乙, 5);
    expect((await 行(项目))?.fixedTotal).toBe(10000);
    expect((await 补日志())[0].userId).toBe(丁);
  });

  it("没权限的人配不了：一行不写、不补固定", async () => {
    const 项目 = await 建订单(乙);
    mocks.user = { ...mocks.user, id: 丙, name: "丙", role: "SALES" };
    const r = await 配(乙, 5);
    expect(r.ok).toBe(false);
    expect((await 行(项目))?.fixedAt ?? null).toBeNull();
  });
});

describe("两人同时配 / 幂等", () => {
  it("甲配 5、丁接着配 8：设置留后写的 8，先固定的行仍是 5%（已固定不动），补固定日志只有一条", async () => {
    const 项目 = await 建订单(乙);
    await 配(乙, 5);
    mocks.user = { ...mocks.user, id: 丁, name: "丁" };
    const r = await 配(乙, 8);
    expect(r.ok).toBe(true);
    expect((await 读按人())[乙].结算金额比例, "以后写的为准").toBe(8);
    expect(await 行(项目), "先固定的不改").toMatchObject({ fixedRateAmount: 5, fixedTotal: 10000 });
    expect(await 补日志()).toHaveLength(1);
  });

  it("同一刻两个请求（5 和 8）：每个项目只固定一次、日志一条；固定值和设置里留下的两个比例之一对得上", async () => {
    const ids = [await 建订单(乙), await 建订单(乙)];
    await Promise.all([配(乙, 5), 配(乙, 8)]);
    const 留 = (await 读按人())[乙].结算金额比例 as number;
    expect([5, 8]).toContain(留);
    for (const id of ids) expect([5, 8], `项目 ${id} 固定比例`).toContain((await 行(id))?.fixedRateAmount);
    expect(await 补日志(), "两个项目各一条，不重复").toHaveLength(2);
    const 之前 = await prisma.entCommission.findMany({ orderBy: { projectId: "asc" } });
    await prisma.$transaction((tx) => 固定实际提成(tx, ids[0]));
    expect(await prisma.entCommission.findMany({ orderBy: { projectId: "asc" } }), "再固定一次一字不变（幂等）").toEqual(之前);
  });

  it("同样的比例再存一次 = 没变，不补、不写日志", async () => {
    const 项目 = await 建订单(乙);
    await 配(乙, 5);
    const n = (await prisma.auditLog.count());
    const r = await 配(乙, 5);
    expect(r.ok && r.变了).toBe(false);
    expect(await prisma.auditLog.count()).toBe(n);
    expect((await 行(项目))?.fixedTotal).toBe(10000);
  });
});

describe("边界量：名下项目数 0 / 51 / 120", () => {
  it("名下没有项目：配比例照常成功，不补", async () => {
    const r = await 配(乙, 5);
    expect(r.ok).toBe(true);
    expect(await 补日志()).toHaveLength(0);
  });
  it("名下 51 个、120 个已确认待配项目：全部补固定（不被 50 条截断），每个一条日志", async () => {
    for (const 数 of [51, 120]) {
      await resetDb();
      invalidateSettingsCache();
      清能力缓存();
      const 新 = await prisma.user.create({ data: { email: `n${数}`, name: "新", title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: 新.id, bizRole: "sales" } });
      const 总 = await prisma.user.create({ data: { email: `d${数}`, name: "总", title: "", role: "ADMIN", password: "x" } });
      await prisma.entMember.create({ data: { userId: 总.id, bizRole: "director" } });
      await 开关(true, false);
      const 客 = (await prisma.customer.create({ data: { name: "客户", phone: "13800000002", salesOwnerId: 新.id } })).id;
      await prisma.project.createMany({
        data: Array.from({ length: 数 }, (_, i) => ({ name: `订单${i}`, customerId: 客, ownerId: 新.id, creatorId: 新.id, phase: "订单", node: "生产备货", amount: 0, settleAmount: 1000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) })),
      });
      mocks.user = { ...mocks.user, id: 总.id, name: "总", role: "ADMIN" };
      const r = await 配(新.id, 10);
      expect(r.ok).toBe(true);
      const 固了 = await prisma.entCommission.count({ where: { fixedAt: { not: null }, fixedTotal: 100 } });
      expect(固了, `期望 ${数} 个都固定，实际 ${固了}`).toBe(数);
      expect(await 补日志()).toHaveLength(数);
    }
  });
});
