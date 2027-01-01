/**
 * 订单阶段金额口径（客户 12-01 定）：订单阶段一律以「合同金额」contractAmount（含合同币种）为准，
 * 合同金额为空才用「金额」amount（和它的币种）；商机、线索阶段仍用 amount。
 * 四处一起改、共用 lib/project/order-amount.ts：看板各列合计、数据页（阶段分布 / 按人 / 成功交付金额 / 外币个数）、渠道统计（累计成交）、提成的成交金额。
 * 业绩报表不改口径（不在这里测，保持原样）。数据全是编造的。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 订单展示金额, 按展示金额分组, 展示外币条件 } from "@/lib/project/order-amount";
import { 读项目列表, 测试用设客户名单一次取全线 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 看板分列 } from "@/lib/project/board";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在, 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 读项目提成, 节点变了的提成, 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 读组织 } from "@/lib/biz-core/org";

type 人 = { id: string; name: string; role: string };
let 管: 人;
let 客户id = "";
let 渠道id = "";
const 作为 = <T,>(fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id: 管.id, name: 管.name, role: 管.role }; 忘掉企业版范围(); return 以谁的身份(管.id, fn); };

type 建参 = { phase: string; node: string; amount: number; currency?: string; contractAmount?: number | null; contractCurrency?: string | null; result?: string; closedAt?: Date };
async function 建(名: string, o: 建参) {
  return prisma.project.create({
    data: { name: 名, customerId: 客户id, ownerId: 管.id, creatorId: 管.id, channelId: 渠道id, currency: "CNY", ...o },
  });
}

describe("订单展示金额（纯函数）", () => {
  const 基 = { amount: 300000, currency: "CNY" };
  it("订单：合同有值取合同（含币种不同）", () => {
    expect(订单展示金额({ phase: "订单", ...基, contractAmount: 46350, contractCurrency: "USD" })).toEqual({ 数: 46350, 币种: "USD" });
  });
  it("订单：合同金额空才取金额；合同币种空时币种退回项目币种", () => {
    expect(订单展示金额({ phase: "订单", ...基, contractAmount: null, contractCurrency: "USD" })).toEqual({ 数: 300000, 币种: "CNY" });
    expect(订单展示金额({ phase: "订单", ...基 })).toEqual({ 数: 300000, 币种: "CNY" });
    expect(订单展示金额({ phase: "订单", ...基, contractAmount: 500, contractCurrency: null })).toEqual({ 数: 500, 币种: "CNY" });
  });
  it("商机、线索阶段不变：有合同金额也取金额", () => {
    expect(订单展示金额({ phase: "商机", ...基, contractAmount: 1, contractCurrency: "USD" })).toEqual({ 数: 300000, 币种: "CNY" });
    expect(订单展示金额({ phase: "线索", ...基, contractAmount: 1, contractCurrency: "USD" })).toEqual({ 数: 300000, 币种: "CNY" });
  });
});

describe("四处汇总一致（读库）", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    const u = await prisma.user.create({ data: { email: "oa@t", name: "管理员", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    管 = { id: u.id, name: u.name, role: "ADMIN" };
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    渠道id = (await prisma.channel.create({ data: { name: "渠道甲|官方", attr: "公域引流", platform: "抖音", channelOwnerId: 管.id } })).id;
    客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 管.id, channelId: 渠道id } })).id;
    // 订单 · 在跟
    await 建("订单合同同币", { phase: "订单", node: "生产备货", amount: 1000, contractAmount: 1200, contractCurrency: "CNY" });
    await 建("订单合同美元", { phase: "订单", node: "生产备货", amount: 300000, contractAmount: 46350, contractCurrency: "USD" });
    await 建("订单合同空", { phase: "订单", node: "生产备货", amount: 800 });
    await 建("订单合同币种空", { phase: "订单", node: "生产备货", amount: 50, contractAmount: 70 });
    // 订单 · 成功交付
    await 建("交付合同", { phase: "订单", node: "尾款结算", result: "成功交付", closedAt: new Date(), amount: 10, contractAmount: 2000, contractCurrency: "CNY" });
    await 建("交付合同空", { phase: "订单", node: "尾款结算", result: "成功交付", closedAt: new Date(), amount: 500 });
    // 商机：有合同金额也取金额
    await 建("商机带合同", { phase: "商机", node: "共识方案", amount: 9000, contractAmount: 1, contractCurrency: "USD" });
  });

  it("按展示金额分组：订单按合同币种归栏，别的阶段不变", async () => {
    const 组 = await 按展示金额分组(prisma, {}, ["phase", "currency"] as const);
    const m = Object.fromEntries(组.map((g) => [`${g.phase}|${g.currency}`, [g._count._all, g._sum.amount]]));
    expect(m).toEqual({
      // 订单 CNY：1200（合同）+ 800（合同空取金额）+ 70（合同币种空退回 CNY）+ 2000 + 500
      "订单|CNY": [5, 1200 + 800 + 70 + 2000 + 500],
      "订单|USD": [1, 46350],
      "商机|CNY": [1, 9000],
    });
  });

  it("看板：各列合计（读项目列表的合计组）订单按合同口径，USD 进美元栏；列头合计跟着走", async () => {
    const d = await 作为(() => 读项目列表(管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 订单 = d.看板合计.filter((g) => g.phase === "订单" && !g.result);
    const 在跟 = Object.fromEntries(订单.map((g) => [g.currency, [g.数, g.amount]]));
    expect(在跟).toEqual({ CNY: [3, 1200 + 800 + 70], USD: [1, 46350] });
    const 列们 = 看板分列(d.行, 字典of(true), undefined, d.看板合计, d.每列);
    const 订单列 = 列们.filter((c) => c.列 === "生产备货");
    expect(订单列).toHaveLength(1);
    expect(订单列[0].合计).toEqual(expect.arrayContaining([{ 币种: "CNY", 合计: 2070 }, { 币种: "USD", 合计: 46350 }]));
    // 商机列不变
    expect(列们.filter((c) => c.合计.length).map((c) => c.合计)).toContainEqual([{ 币种: "CNY", 合计: 9000 }]);
  });

  it("看板：行合计（团队版 / 没给全部时按行算）同口径", () => {
    const 行 = (phase: string, amount: number, contractAmount: number | null, contractCurrency: string | null) => ({
      id: phase + amount, name: "x", phase, node: "n", result: null, amount, currency: "CNY", contractAmount, contractCurrency, updatedAt: "2026-12-01T00:00:00Z",
    }) as unknown as Parameters<typeof 看板分列>[0][number];
    const 列们 = 看板分列([行("订单", 300000, 46350, "USD"), 行("订单", 100, null, null), 行("商机", 7, 1, "USD")]);
    expect(列们.find((c) => c.列 === "订单")?.合计).toEqual(expect.arrayContaining([{ 币种: "USD", 合计: 46350 }, { 币种: "CNY", 合计: 100 }]));
    expect(列们.find((c) => c.列 === "商机")?.合计).toEqual([{ 币种: "CNY", 合计: 7 }]);
  });

  it("数据页：阶段分布订单金额 / 按人订单金额只算本位币的合同口径，外币另数；成功交付金额同口径", async () => {
    const 数 = await 项目现在("CNY");
    const 订单 = 数.阶段.find((a) => a.phase === "订单")!;
    expect(订单).toMatchObject({ count: 4, amount: 1200 + 800 + 70 });
    expect(数.阶段.find((a) => a.phase === "商机")).toMatchObject({ count: 1, amount: 9000 });
    // 外币：在跟里展示币种不是 CNY 且金额 > 0 的 = 美元那一单（原金额是 CNY，改前不会算外币）
    expect(数.外币).toBe(1);
    expect(数.按人[0]).toMatchObject({ 订单: 4, 订单金额: 2070, 商机金额: 9000 });
    const 一段 = await 项目一段(new Date(Date.now() - 3650 * 86400e3), new Date(Date.now() + 3650 * 86400e3), "month", "CNY");
    expect(一段.合计.成功交付).toBe(2);
    expect(一段.合计.交付金额).toBe(2000 + 500);
    // 美元版（本位币换成 USD）：在跟订单只剩美元那一单
    const 美 = await 项目现在("USD");
    expect(美.阶段.find((a) => a.phase === "订单")?.amount).toBe(46350);
  });

  it("一致性：看板订单列合计 = 数据页订单金额（本位币 CNY / USD 各一遍）", async () => {
    const d = await 作为(() => 读项目列表(管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 看板订单 = (币: string) => d.看板合计.filter((g) => g.phase === "订单" && !g.result && g.currency === 币).reduce((n, g) => n + g.amount, 0);
    expect((await 项目现在("CNY")).阶段.find((a) => a.phase === "订单")!.amount).toBe(看板订单("CNY"));
    expect((await 项目现在("USD")).阶段.find((a) => a.phase === "订单")!.amount).toBe(看板订单("USD"));
  });

  it("渠道统计：累计成交订单按合同口径、按合同币种分币种", async () => {
    const 统 = await 读渠道统计([{ id: 渠道id, createdAt: new Date(Date.now() - 3650 * 86400e3), endDate: null }], new Date());
    const 成交 = Object.fromEntries(统[渠道id].累计成交.map((x) => [x.币种, x.合计]));
    // 在跟 + 交付都算（异常状态不算）：CNY 1200 + 800 + 70 + 2000 + 500
    expect(成交).toEqual({ CNY: 4570, USD: 46350 });
  });

  it("提成：成交金额 / 币种取订单展示金额；商机阶段预估仍用金额", async () => {
    const 组织 = await 读组织();
    const 卡 = async (名: string) => {
      const p = await prisma.project.findFirstOrThrow({ where: { name: 名 } });
      return 读项目提成(管, p, [], 组织, () => "x", prisma);
    };
    expect(await 卡("订单合同美元")).toMatchObject({ 币种: "USD", 成交金额: 46350 });
    expect(await 卡("订单合同空")).toMatchObject({ 币种: "CNY", 成交金额: 800 });
    expect(await 卡("商机带合同")).toMatchObject({ 币种: "CNY", 成交金额: 9000 });
  });
});

describe("提成跨币种 + 宽词 / 后筛路径（读库）", () => {
  const 卡 = async (名: string) => {
    const p = await prisma.project.findFirstOrThrow({ where: { name: 名 } });
    return 读项目提成(管, p, [], await 读组织(), () => "x", prisma);
  };
  const 固定 = async (名: string) => {
    const p = await prisma.project.findFirstOrThrow({ where: { name: 名 } });
    await prisma.$transaction((tx) => 节点变了的提成(tx, p.id, { phase: "商机", node: "首款支付" }, { phase: "订单", node: "生产备货" }, { id: "" }));
    return prisma.entCommission.findUnique({ where: { projectId: p.id } });
  };

  beforeAll(async () => {
    // 公海里的订单（后筛路径只在项目公海里生效）
    await 建("公海合同美元", { phase: "订单", node: "生产备货", amount: 300000, contractAmount: 100, contractCurrency: "USD" });
    await 建("公海合同同币", { phase: "订单", node: "生产备货", amount: 5, contractAmount: 50, contractCurrency: "CNY" });
    await prisma.project.updateMany({ where: { name: { startsWith: "公海合同" } }, data: { pooledAt: new Date() } });
    // 提成：底价都按金额币种（CNY）填
    const 提 = async (名: string, o: 建参) => {
      const p = await 建(名, o);
      await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 1000 } });
    };
    await 提("提成跨币种", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 500, contractCurrency: "USD" });
    await 提("提成同币种", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 4000, contractCurrency: "CNY" });
    await 提("提成合同币种空串", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 4000, contractCurrency: "" });
  });

  it("提成卡：合同币种与金额币种不同且已填底价 → 预估不算、给提示；同币种 / 合同币种空串照算", async () => {
    const 跨 = (await 卡("提成跨币种"))!;
    expect(跨).toMatchObject({ 币种: "USD", 成交金额: 500, 预估: null, 提示: "底价是按 CNY 填的，现在成交币种是 USD，请按 USD 重填" });
    expect(跨.每人.every((x) => x.金额 == null || x.金额 === 0)).toBe(true);
    const 同 = (await 卡("提成同币种"))!;
    expect(同).toMatchObject({ 币种: "CNY", 成交金额: 4000 });
    expect(同.预估).not.toBeNull();
    expect(同.提示).toBeUndefined();
    // 合同币种空串 = 退回项目币种 CNY，不算跨币种
    const 空 = (await 卡("提成合同币种空串"))!;
    expect(空.币种).toBe("CNY");
    expect(空.预估).not.toBeNull();
    expect(空.提示).toBeUndefined();
  });

  it("进订单固定实际提成：跨币种不固定；同币种、合同币种空串照固定", async () => {
    expect((await 固定("提成跨币种"))?.fixedAt).toBeNull();
    const 同 = await 固定("提成同币种");
    expect(同?.fixedAt).not.toBeNull();
    expect(同?.fixedDeal).toBe(4000);
    expect((await 固定("提成合同币种空串"))?.fixedAt).not.toBeNull();
  });

  it("展示外币条件：合同币种空串 / null 同样退回项目币种（CNY 订单不算外币）", async () => {
    const 数 = await prisma.project.count({ where: { AND: [{ name: "提成合同币种空串" }, 展示外币条件("CNY")] } });
    expect(数).toBe(0);
    const 外 = await prisma.project.count({ where: { AND: [{ name: "提成合同币种空串" }, 展示外币条件("USD")] } });
    expect(外).toBe(1);
  });

  it("宽词一次取全路径：看板合计与分列各取一致（订单取合同金额 + 合同币种）", async () => {
    const 合计 = async () => {
      const d = await 作为(() => 读项目列表(管, { 客户: { id: { in: [客户id] } } }, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
      return d.看板合计.map((g) => `${g.phase}|${g.node}|${g.result}|${g.currency}|${g.数}|${g.amount}`).sort();
    };
    测试用设客户名单一次取全线(1e9);
    const 分列各取 = await 合计();
    测试用设客户名单一次取全线(0);
    try {
      const 一次取全 = await 合计();
      expect(一次取全).toEqual(分列各取);
      expect(一次取全.some((x) => x.startsWith("订单|生产备货|null|USD|"))).toBe(true);
    } finally { 测试用设客户名单一次取全线(2000); }
  });

  it("后筛路径（收回次数筛，项目公海）：看板合计按合同金额 / 合同币种", async () => {
    const d = await 作为(() => 读项目列表(管, { pool: "1", recycled: "0" }, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const m = Object.fromEntries(d.看板合计.filter((g) => g.phase === "订单").map((g) => [g.currency, [g.数, g.amount]]));
    expect(m).toEqual({ USD: [1, 100], CNY: [1, 50] });
  });
});

describe("底价币种（迁移 201）：填底价记成交币种，对不上就不固定、重填放行", () => {
  const 项 = (名: string) => prisma.project.findFirstOrThrow({ where: { name: 名 } });
  const 卡 = async (名: string) => 读项目提成(管, await 项(名), [], await 读组织(), () => "x", prisma);
  const 行 = async (名: string) => prisma.entCommission.findUnique({ where: { projectId: (await 项(名)).id } });
  const 进订单 = async (名: string) => {
    const p = await 项(名);
    await prisma.$transaction((tx) => 节点变了的提成(tx, p.id, { phase: "商机", node: "首款支付" }, { phase: "订单", node: "生产备货" }, { id: "" }));
    return 行(名);
  };
  const 填 = async (名: string, v: number | null) => 存项目底价(管, (await 项(名)).id, v);

  beforeAll(async () => {
    await 建("币种-订单美元", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 500, contractCurrency: "USD" });
    await 建("币种-商机", { phase: "商机", node: "需求确认", amount: 3000, contractAmount: 500, contractCurrency: "USD" });
    await 建("币种-旧数据跨币", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 500, contractCurrency: "USD" });
    await 建("币种-旧数据同币", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 4000, contractCurrency: "CNY" });
    await 建("币种-事后改币种", { phase: "订单", node: "生产备货", amount: 3000, contractAmount: 4000, contractCurrency: "CNY" });
    for (const n of ["币种-旧数据跨币", "币种-旧数据同币"]) await prisma.entCommission.create({ data: { projectId: (await 项(n)).id, basePrice: 100 } });
  });

  it("订单阶段填底价：记合同币种；底价币种 == 展示币种 → 照常算并固定", async () => {
    expect(await 填("币种-订单美元", 100)).toMatchObject({ ok: true, 变了: true, 固定了: true });
    expect(await 行("币种-订单美元")).toMatchObject({ basePrice: 100, basePriceCurrency: "USD", fixedDeal: 500 });
    const c = (await 卡("币种-订单美元"))!;
    expect(c.提示).toBeUndefined();
    expect(c.实际).not.toBeNull();
  });

  it("商机阶段填底价：记项目币种（商机不取合同币种）", async () => {
    expect(await 填("币种-商机", 100)).toMatchObject({ ok: true, 变了: true });
    expect(await 行("币种-商机")).toMatchObject({ basePriceCurrency: "CNY" });
    const c = (await 卡("币种-商机"))!;
    expect(c.提示).toBeUndefined();
    expect(c.预估).not.toBeNull();
  });

  it("旧数据（底价币种空）且展示币种 != 项目币种 → 不固定、提示重填；重填后放行并固定", async () => {
    expect((await 卡("币种-旧数据跨币"))).toMatchObject({ 预估: null, 提示: expect.stringContaining("请按") });
    expect((await 进订单("币种-旧数据跨币"))?.fixedAt).toBeNull();
    // 重填同一个数也要写币种、放行
    expect(await 填("币种-旧数据跨币", 100)).toMatchObject({ ok: true, 变了: true, 固定了: true });
    expect(await 行("币种-旧数据跨币")).toMatchObject({ basePriceCurrency: "USD", fixedDeal: 500 });
    expect((await 卡("币种-旧数据跨币"))!.提示).toBeUndefined();
  });

  it("旧数据（底价币种空）且展示币种 == 项目币种 → 照常算并固定", async () => {
    expect((await 卡("币种-旧数据同币"))!.提示).toBeUndefined();
    expect((await 进订单("币种-旧数据同币"))?.fixedAt).not.toBeNull();
  });

  it("底价币种有值但和现在展示币种不同（填后改了合同币种）→ 提示重填、不固定；重填放行；清空底价连币种一起清", async () => {
    const p = await 项("币种-事后改币种");
    await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 100, basePriceCurrency: "CNY" } });
    await prisma.project.update({ where: { id: p.id }, data: { contractCurrency: "EUR" } });
    expect(await 卡("币种-事后改币种")).toMatchObject({ 币种: "EUR", 预估: null, 提示: expect.stringContaining("请按") });
    expect((await 进订单("币种-事后改币种"))?.fixedAt).toBeNull();
    expect(await 填("币种-事后改币种", 100)).toMatchObject({ ok: true, 变了: true, 固定了: true });
    expect(await 行("币种-事后改币种")).toMatchObject({ basePriceCurrency: "EUR" });
    // 已固定的不让改；换一个没固定的验证清空
    expect(await 填("币种-商机", null)).toMatchObject({ ok: true, 变了: true });
    expect(await 行("币种-商机")).toMatchObject({ basePrice: null, basePriceCurrency: null });
  });
});
