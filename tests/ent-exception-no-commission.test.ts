/**
 * E-789：订单阶段结局是「异常状态」（作废、纠纷取消、项目停滞，不看类别名）的单不算业绩、不算提成；改回进程恢复照算。
 * 钉：不固定（填底价 / 进订单两条路）、标异常不清已固定（只读时排除，底价仍锁、更正值保留、更正 / 线下结清服务端拒）、改回进程只补固定、提成卡不计、补底价不催、
 * AI 提成表不列、AI 项目表带汇总须知、复盘「成交」不含异常而「转订单」照旧。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改项目节点 } from "@/lib/project/node-write";
import { 补底价键, 读底价提示, 读项目提成, 存项目底价, 更正实际提成 } from "@/lib/project/commission-db";
import { 补发补底价提醒 } from "@/lib/project/commission-baseprice-resend";
import { 标提成已线下结清 } from "@/lib/project/commission-offline";
import { 读组织 } from "@/lib/enterprise/org";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 项目一段 } from "../src/app/(app)/overview/project-stats";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 经理: 人, 乙: 人;
let 客户: string;
let 序 = 0;
const 建人 = async (email: string, name: string, role = "SALES"): Promise<人> => ({ id: (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id, name, role });
const 项目 = async (补: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", ...补 } })).id;
const 改 = (id: string, 从: { phase: string; node: string; result: string | null }, 到: { phase: string; node: string; result: string | null }) =>
  prisma.$transaction((tx) => 改项目节点(tx, { projectId: id, 从, 到, 操作人: { id: 乙.id }, 另写: {}, 留痕: { userId: 乙.id } }));
const 订单 = (result: string | null) => ({ phase: "订单", node: "生产备货", result });
const 提成行 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id } });
const 卡 = async (who: 人, id: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id } });
  return 读项目提成(who, p, [], await 读组织(), (u) => u, prisma);
};
const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
  );

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 建人("dir", "总管", "ADMIN");
  经理 = await 建人("mgr", "经理");
  乙 = await 建人("yi", "乙");
  await prisma.entMember.createMany({
    data: [
      { userId: 总管.id, bizRole: "director" },
      { userId: 经理.id, bizRole: "sales_mgr" },
      { userId: 乙.id, bizRole: "sales", managerId: 经理.id },
    ],
  });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 乙.id } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("不固定：异常单填底价、进订单都不固定", () => {
  it("订单阶段结局异常、填底价 → 底价存下、不固定", async () => {
    const id = await 项目({ result: "异常状态" });
    const r = await 以谁的身份(乙.id, () => 存项目底价({ id: 乙.id, role: "SALES" } as never, id, 6000));
    expect(r).toMatchObject({ ok: true, 变了: true, 固定了: false });
    expect(await 提成行(id)).toMatchObject({ basePrice: 6000, fixedAt: null, fixedTotal: null });
  });

  it("对照：同样的单没标异常 → 填底价当场固定", async () => {
    const id = await 项目();
    const r = await 以谁的身份(乙.id, () => 存项目底价({ id: 乙.id, role: "SALES" } as never, id, 6000));
    expect(r).toMatchObject({ ok: true, 固定了: true });
    expect((await 提成行(id))?.fixedAt).not.toBeNull();
  });

  it("商机进订单时结局已是异常（有底价）→ 不固定", async () => {
    const id = await 项目({ phase: "商机", node: "方案报价" });
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 6000 } });
    await 改(id, { phase: "商机", node: "方案报价", result: null }, 订单("异常状态"));
    expect(await 提成行(id)).toMatchObject({ basePrice: 6000, fixedAt: null });
  });
});

describe("同阶段结局变化：标异常不清已固定（读时排除）、改回进程只补固定", () => {
  const 赢单固定 = async (底价 = 6000) => {
    const id = await 项目();
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 底价 } });
    await 改(id, { phase: "商机", node: "方案报价", result: null }, 订单(null)); // 进订单 = 赢单固定
    return id;
  };

  it("已固定 → 标异常：行原样保留、卡显示不计；底价改不了；改回进程仍是原值、fixedAt 不变、没有清除记录", async () => {
    const id = await 赢单固定();
    const 固定 = (await 提成行(id))!;
    expect(固定.fixedAt).not.toBeNull();
    expect(固定.fixedTotal).toBeGreaterThan(0);

    await prisma.project.update({ where: { id }, data: { result: "异常状态" } });
    await 改(id, 订单(null), 订单("异常状态"));
    expect(await 提成行(id)).toEqual(固定);
    expect(await 以谁的身份(乙.id, () => 卡(乙, id))).toMatchObject({ 异常不计: true, 预估: null, 实际: null, 每人: [] });
    // 异常期间底价照样改不了（已固定）
    const r = await 以谁的身份(乙.id, () => 存项目底价({ id: 乙.id, role: "SALES" } as never, id, 100));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("已经赢单");

    await prisma.project.update({ where: { id }, data: { result: null } });
    await 改(id, 订单("异常状态"), 订单(null));
    expect(await 提成行(id)).toEqual(固定);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "clear-commission" } })).toBe(0);
  });

  it("总管理更正成 Y → 标异常 → 改回：仍是 Y", async () => {
    const id = await 赢单固定();
    const r = await 以谁的身份(总管.id, () => 更正实际提成({ id: 总管.id, role: "ADMIN" } as never, id, 12345.67, "核对后更正"));
    expect(r).toMatchObject({ ok: true, 变了: true });
    await prisma.project.update({ where: { id }, data: { result: "异常状态" } });
    await 改(id, 订单(null), 订单("异常状态"));
    await prisma.project.update({ where: { id }, data: { result: null } });
    await 改(id, 订单("异常状态"), 订单(null));
    expect((await 提成行(id))?.fixedTotal).toBe(12345.67);
  });

  it("异常状态下服务端拒更正实际提成、已固定的标线下结清；没固定的可标可撤；改回后更正又可以", async () => {
    const id = await 赢单固定();
    await prisma.project.update({ where: { id }, data: { result: "异常状态" } });
    const 更 = await 以谁的身份(总管.id, () => 更正实际提成({ id: 总管.id, role: "ADMIN" } as never, id, 1, "试"));
    expect(更).toMatchObject({ ok: false });
    expect((更 as { error: string }).error).toContain("异常状态");
    // 异常单标线下结清放行（M-提成-04：两种都是「不计」）；已固定的照旧拒
    const 已固定标 = await 以谁的身份(总管.id, () => 标提成已线下结清({ id: 总管.id, role: "ADMIN", name: "总管" } as never, id, true));
    expect(已固定标).toMatchObject({ ok: false });
    const 没固定 = await 项目({ result: "异常状态" });
    const 标 = await 以谁的身份(总管.id, () => 标提成已线下结清({ id: 总管.id, role: "ADMIN", name: "总管" } as never, 没固定, true));
    expect(标).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 没固定 } })).commissionOfflineSettledAt).not.toBeNull();
    expect(await 以谁的身份(总管.id, () => 标提成已线下结清({ id: 总管.id, role: "ADMIN", name: "总管" } as never, 没固定, false))).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 没固定 } })).commissionOfflineSettledAt).toBeNull();
    await prisma.project.update({ where: { id }, data: { result: null } });
    expect(await 以谁的身份(总管.id, () => 更正实际提成({ id: 总管.id, role: "ADMIN" } as never, id, 1, "试"))).toMatchObject({ ok: true, 变了: true });
  });

  it("没标异常的同阶段改节点 / 结局（丢单等）：不动已固定的提成", async () => {
    const id = await 赢单固定();
    await 改(id, 订单(null), { phase: "订单", node: "验收交付", result: "交付结清" });
    expect((await 提成行(id))?.fixedAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "clear-commission" } })).toBe(0);
  });

  it("没底价标异常 → 改回进程：不凭空固定；之后填底价才固定", async () => {
    const id = await 项目();
    await 改(id, 订单(null), 订单("异常状态"));
    await 改(id, 订单("异常状态"), 订单(null));
    expect((await 提成行(id))?.fixedAt ?? null).toBeNull();
    const r = await 以谁的身份(乙.id, () => 存项目底价({ id: 乙.id, role: "SALES" } as never, id, 6000));
    expect(r).toMatchObject({ ok: true, 固定了: true });
  });

  it("标了线下结清的异常单改回进程：仍不固定（原条件）", async () => {
    const id = await 项目({ commissionOfflineSettledAt: new Date("2026-11-01T00:00:00Z") });
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 6000 } });
    await 改(id, 订单("异常状态"), 订单(null));
    expect((await 提成行(id))?.fixedAt ?? null).toBeNull();
  });
});

describe("提成卡、补底价提醒", () => {
  it("异常单：销售 / 销售管理 / 总管理看到的卡都是「不计」（预估、实际、每人为空，不催底价）；改回进程恢复", async () => {
    const id = await 项目({ result: "异常状态" });
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 6000 } });
    for (const who of [乙, 经理, 总管]) {
      const 卡片 = await 以谁的身份(who.id, () => 卡(who, id));
      expect(卡片, who.name).not.toBeNull();
      expect(卡片).toMatchObject({ 异常不计: true, 预估: null, 实际: null, 每人: [] });
      expect(卡片!.待补底价).toBeUndefined();
    }
    await prisma.project.update({ where: { id }, data: { result: null } });
    const 回 = await 以谁的身份(乙.id, () => 卡(乙, id));
    expect(回!.异常不计).toBeUndefined();
    expect(回!.预估).not.toBeNull();
  });

  it("异常单没填底价：卡不带「待补底价」、头部不标没填底价；非异常照旧", async () => {
    const 异常 = await 项目({ result: "异常状态" });
    const 正常 = await 项目();
    const org = await 读组织();
    const 提示 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } }).then((p) => 读底价提示({ id: 乙.id, role: "SALES" } as never, p, org, prisma));
    expect(await 以谁的身份(乙.id, () => 提示(异常))).toBeNull();
    expect(await 以谁的身份(乙.id, () => 提示(正常))).toEqual({ 能填: true });
  });

  it("补底价提醒：异常单不发（实时、存量补发都不发，也不算进「符合」）；改回进程后发一条", async () => {
    const 异常 = await 项目({ result: "异常状态" });
    const 正常 = await 项目();
    const r = await prisma.$transaction((tx) => 补发补底价提醒(tx, true, new Date("2000-01-01T00:00:00Z")));
    expect(r.符合).toBe(1);
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(异常) } })).toBe(0);
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(正常) } })).toBe(1);
    await prisma.project.update({ where: { id: 异常 }, data: { result: null } });
    await 改(异常, 订单("异常状态"), 订单(null));
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(异常) } })).toBe(1);
    // 再标异常、再改回（来回两次）：仍只有 1 条
    await prisma.project.update({ where: { id: 异常 }, data: { result: "异常状态" } });
    await 改(异常, 订单(null), 订单("异常状态"));
    await prisma.project.update({ where: { id: 异常 }, data: { result: null } });
    await 改(异常, 订单("异常状态"), 订单(null));
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(异常) } })).toBe(1);
  });

  it("改回后再标异常再改回：补底价提醒仍然只有 1 条", async () => {
    const id = await 项目({ result: "异常状态" });
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(id) } })).toBe(0);
    await prisma.project.update({ where: { id }, data: { result: null } });
    await 改(id, 订单("异常状态"), 订单(null));
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(id) } })).toBe(1);
    await prisma.project.update({ where: { id }, data: { result: "异常状态" } });
    await 改(id, 订单(null), 订单("异常状态"));
    await prisma.project.update({ where: { id }, data: { result: null } });
    await 改(id, 订单("异常状态"), 订单(null));
    expect(await prisma.entNotice.count({ where: { dedupeKey: 补底价键(id) } })).toBe(1);
  });
});

describe("AI 问数", () => {
  it("提成表 / 提成分配表不列异常单；改回进程后列出", async () => {
    const 异常 = await 项目({ result: "异常状态" });
    const 正常 = await 项目();
    for (const id of [异常, 正常]) {
      await prisma.entCommission.create({ data: { projectId: id, basePrice: 6000 } });
      await prisma.projectMember.create({ data: { projectId: id, userId: 经理.id, inviteStatus: "JOINED" } });
      await prisma.entCommissionSplit.create({ data: { projectId: id, userId: 经理.id, percent: 30, setById: 乙.id } });
    }
    // 先暖一下可见范围缓存（冷缓存下 query_records 提成表会等自己，只有测试环境才有；页面请求里前面早已查过）
    const 列 = async (表: string, 谁: 人) => {
      await 跑("list_projects", {}, 谁);
      const r = (await 跑("query_records", { 表 }, 谁)).data as { 结果?: Record<string, unknown>[] };
      return (r.结果 ?? []).map((x) => x["projectId"] ?? x["所属项目"]);
    };
    for (const 谁 of [乙, 经理, 总管]) {
      const 提成 = await 列("提成", 谁);
      expect(提成, 谁.name).toContain(正常);
      expect(提成, 谁.name).not.toContain(异常);
      expect((await 列("提成分配", 谁)).length, 谁.name).toBe(1);
    }
    await prisma.project.update({ where: { id: 异常 }, data: { result: null } });
    expect(await 列("提成", 总管)).toContain(异常);
  });

  it("订单金额合计由服务端按全量算：31 单（1 异常、1 外币、1 无合同老单）不受 30 行上限影响，异常改回后加进去", async () => {
    const 异常 = await 项目({ result: "异常状态", amount: 777 });
    await 项目({ amount: 5000, currency: "USD" });
    await 项目({ amount: 999, source: "history-deal-no-contract" });
    for (let i = 0; i < 28; i++) await 项目({ amount: 100 });
    const 取 = async () => {
      const l = (await 跑("list_projects", { result: "全部" }, 总管)).data as { 订单金额合计: Record<string, number>; 项目: Record<string, unknown>[] };
      const q = (await 跑("query_records", { 表: "项目" }, 总管)).data as { 订单金额合计: Record<string, number> };
      return { l, q };
    };
    const { l, q } = await 取();
    expect(l.项目.length).toBeLessThanOrEqual(30);
    expect(l.订单金额合计).toEqual({ CNY: 2800, USD: 5000 });
    expect(q.订单金额合计).toEqual({ CNY: 2800, USD: 5000 });
    const 只异常 = (await 跑("list_projects", { result: "异常状态" }, 总管)).data as { 项目: Record<string, unknown>[]; 订单金额合计: Record<string, number> };
    expect(只异常.项目[0]?.金额说明).toContain("不计业绩");
    expect(只异常.订单金额合计).toEqual({});
    await prisma.project.update({ where: { id: 异常 }, data: { result: null } });
    const 后 = await 取();
    expect(后.l.订单金额合计).toEqual({ CNY: 3577, USD: 5000 });
    expect(后.q.订单金额合计).toEqual({ CNY: 3577, USD: 5000 });
  });

  it("销售看不到同事的订单：三处合计都不含那 900，总管合计 1000", async () => {
    const 甲 = await 建人("jia-e789", "甲");
    const 丙 = await 建人("bing-e789", "丙");
    await prisma.entMember.createMany({
      data: [
        { userId: 甲.id, bizRole: "sales" },
        { userId: 丙.id, bizRole: "sales" },
      ],
    });
    await setSetting("enterprise.rule.org_scope", true);
    invalidateSettingsCache();
    忘掉企业版范围();
    const 甲客 = (await prisma.customer.create({ data: { name: "甲侧客户", phone: "13900000011", salesOwnerId: 甲.id } })).id;
    const 丙客 = (await prisma.customer.create({ data: { name: "丙侧独有词", phone: "13900000012", salesOwnerId: 丙.id } })).id;
    const 建单 = (客: string, 谁: 人, 名: string, 金额: number) =>
      prisma.project.create({ data: { name: 名, customerId: 客, ownerId: 谁.id, creatorId: 谁.id, phase: "订单", node: "生产备货", amount: 金额, currency: "CNY" } });
    await 建单(甲客, 甲, "甲的订单", 100);
    await 建单(丙客, 丙, "丙的订单", 900);
    const 合计 = async (工具: string, args: Record<string, unknown>, 谁: 人) => {
      const data = (await 跑(工具, args, 谁)).data as { 订单金额合计: Record<string, number>; 项目?: { 名称: string }[] };
      return data;
    };
    const 甲列 = await 合计("list_projects", { result: "全部" }, 甲);
    expect(甲列.订单金额合计).toEqual({ CNY: 100 });
    expect(甲列.项目?.map((p) => p.名称)).toEqual(["甲的订单"]);
    const 甲词 = await 合计("list_projects", { keyword: "丙侧独有" }, 甲);
    expect(甲词.项目 ?? []).toEqual([]);
    expect(甲词.订单金额合计).toEqual({});
    const 甲查 = await 合计("query_records", { 表: "项目" }, 甲);
    expect(甲查.订单金额合计).toEqual({ CNY: 100 });
    const 管列 = await 合计("list_projects", { result: "全部" }, 总管);
    const 管查 = await 合计("query_records", { 表: "项目" }, 总管);
    expect(管列.订单金额合计).toEqual({ CNY: 1000 });
    expect(管查.订单金额合计).toEqual({ CNY: 1000 });
  });

  it("有关键词时订单金额合计只按列出的计入行，不含没命中的、异常的、历史回填", async () => {
    await 项目({ name: "词甲单", amount: 100 });
    await 项目({ name: "词乙单", amount: 200 });
    await 项目({ name: "词异常", amount: 777, result: "异常状态" });
    await 项目({ name: "别的大单", amount: 9000 });
    await 项目({ name: "词回填", amount: 5000, source: "history-analysis" });
    const l = (await 跑("list_projects", { result: "全部", keyword: "词" }, 总管)).data as {
      订单金额合计: Record<string, number>; 订单金额合计说明: string; 项目: { 名称: string }[];
    };
    expect(l.项目.map((p) => p.名称).sort()).toEqual(["词甲单", "词乙单", "词异常", "词回填"].sort());
    expect(l.订单金额合计).toEqual({ CNY: 300 });
    expect(l.订单金额合计说明).toContain("按上面列出的这批");
  });

  it("query_records 合计再并一次不进统计：历史分析回填的订单不进合计", async () => {
    await 项目({ amount: 100 });
    await 项目({ name: "回填单", amount: 8888, source: "history-analysis" });
    const q = (await 跑("query_records", { 表: "项目" }, 总管)).data as { 订单金额合计: Record<string, number>; 结果: { 名称?: string }[] };
    expect(q.订单金额合计).toEqual({ CNY: 100 });
    expect(JSON.stringify(q.结果)).not.toContain("回填单");
  });

  it("条件只限异常状态且合计为空：说明换成不计业绩、不汇总金额，不让人答 0 元", async () => {
    await 项目({ amount: 100 });
    await 项目({ name: "词异常", amount: 777, result: "异常状态" });
    const 说明 = "异常状态的项目不计业绩，不汇总金额";
    const q = (await 跑("query_records", { 表: "项目", 条件: [{ 字段: "结局", 运算: "等于", 值: "异常状态" }] }, 总管)).data as { 订单金额合计: Record<string, number>; 订单金额合计说明: string };
    expect(q.订单金额合计).toEqual({});
    expect(q.订单金额合计说明).toBe(说明);
    const 属 = (await 跑("query_records", { 表: "项目", 条件: [{ 字段: "结局", 运算: "属于", 值: ["异常状态"] }] }, 总管)).data as { 订单金额合计说明: string };
    expect(属.订单金额合计说明).toBe(说明);
    const 丢 = (await 跑("query_records", { 表: "项目", 条件: [{ 字段: "结局", 运算: "等于", 值: "丢单" }] }, 总管)).data as { 订单金额合计: Record<string, number>; 订单金额合计说明: string };
    expect(丢.订单金额合计).toEqual({});
    expect(丢.订单金额合计说明).toContain("服务端按全部符合条件");
    expect(丢.订单金额合计说明).not.toContain("不汇总金额");
    const 全 = (await 跑("query_records", { 表: "项目" }, 总管)).data as { 订单金额合计: Record<string, number>; 订单金额合计说明: string };
    expect(全.订单金额合计).toEqual({ CNY: 100 });
    expect(全.订单金额合计说明).toContain("服务端按全部符合条件");
    const 列 = (await 跑("list_projects", { result: "异常状态" }, 总管)).data as { 订单金额合计: Record<string, number>; 订单金额合计说明: string };
    expect(列.订单金额合计).toEqual({});
    expect(列.订单金额合计说明).toBe(说明);
    const 词 = (await 跑("list_projects", { result: "异常状态", keyword: "词" }, 总管)).data as { 订单金额合计: Record<string, number>; 订单金额合计说明: string };
    expect(词.订单金额合计).toEqual({});
    expect(词.订单金额合计说明).toBe(说明);
  });
});

describe("复盘「成交」「转订单」", () => {
  it("转订单照旧数、成交不含现在是异常的；改回进程恢复", async () => {
    const 异常 = await 项目({ phase: "商机", node: "方案报价" });
    const 正常 = await 项目({ phase: "商机", node: "方案报价" });
    for (const id of [异常, 正常]) await 改(id, { phase: "商机", node: "方案报价", result: null }, 订单(null));
    await prisma.project.update({ where: { id: 异常 }, data: { result: "异常状态", closedAt: new Date() } });
    const 段 = () => 项目一段(new Date(Date.now() - 86400000), new Date(Date.now() + 86400000), "day" as never, "CNY");
    const 一 = await 以谁的身份(总管.id, 段);
    expect(一.合计.转订单).toBe(2);
    expect(一.合计.异常状态).toBe(1);
    expect(一.成交).toBe(1);
    expect(一.合计.交付金额).toBe(0);
    await prisma.project.update({ where: { id: 异常 }, data: { result: null, closedAt: null } });
    expect((await 以谁的身份(总管.id, 段)).成交).toBe(2);
  });
});
