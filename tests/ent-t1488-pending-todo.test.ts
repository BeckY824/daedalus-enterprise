/**
 * T-1488：财务待办「老订单提成待定」——取数、可见范围、分页、批量选、合并通知。财务板块真开着。数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图中: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图写拦: async () => { if (mocks.视图中) throw new Error("正在看别人的视角，不能改"); } }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 读老订单提成待定Action, 批量判项目提成待判定 } from "@/packs/finance/ui/invoicing/board/pending-judge-actions";
import { 可标已开票键, 只看某人键 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 只有财务能判话 } from "@/lib/project/commission-offline-words";
import { 开票列表财务 } from "@/lib/project/finance-board/people";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 乙: 人, 经理: 人, 财: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string, id?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { id, email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
let 客户id = "";
const 不在话 = "这个项目已经不在了，刷新看看";

const 开板 = async (开: boolean) => {
  await 写能力开关("finance-mgmt", 开); await 写能力开关("finance-board", 开);
  清(); 清能力缓存(); await 载入能力开关();
  expect(财务板块开着()).toBe(开);
};
const 现在 = 北京时刻(北京日期());
const 备 = async ({ 底价 = true, 名 = "编造订单", 前 = 1000, ...x }: { 底价?: boolean; 名?: string; 前?: number; deletedAt?: Date; result?: string; commissionOfflinePendingAt?: Date | null; commissionOfflineSettledAt?: Date; ownerId?: string; pooledAt?: Date } = {}) => {
  const p = await prisma.project.create({ data: {
    name: 名, customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", result: "交付结清", amount: 150000, currency: "CNY",
    closedAt: new Date(现在.getTime() - 前), commissionOfflinePendingAt: new Date(现在.getTime() - 前),
    settleStatus: 结算状态值.已确认, settleAmount: 120000, settleCurrency: "CNY", settleConfirmedAt: new Date(现在.getTime() - 500),
    ...x,
  } });
  if (底价) await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 100000, basePriceCurrency: "CNY", updatedById: 乙.id } });
  return p.id;
};
const 读 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { commissionOfflinePendingAt: true } });
const 固定于 = async (id: string) => (await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null;
const 待办 = (u: 人) => 以(u, () => 读财务待办(u as never, 现在));
const 翻 = (u: 人, 页 = 1) => 以(u, () => 读老订单提成待定Action(页));
const 批 = (u: 人, ids: string[], 选: "线下" | "系统算" = "系统算") => 以(u, () => 批量判项目提成待判定(ids, 选));
const 结果们 = async (p: ReturnType<typeof 批>) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.结果.map((x) => x.结果); };
const 通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "提成" } });
const 打不开的财务 = async () => {
  await prisma.entMember.update({ where: { userId: 财.id }, data: { bizRole: "sales" } });
  await prisma.user.update({ where: { id: 财.id }, data: { role: "SALES" } });
  财 = { ...财, role: "SALES" };
  清();
};

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); mocks.视图中 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  乙 = await 造人("s1", "测试销售甲", "SALES", "sales");
  经理 = await 造人("mg", "测试销售管理", "SALES", "sales_mgr");
  await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 经理.id } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  财 = await 造人("fin", "测试财务", "ADMIN", "admin", [...开票列表财务][0]);
  await setSetting(可标已开票键, [财.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000002", salesOwnerId: 乙.id } })).id;
  清();
});
beforeEach(async () => { await 开板(true); });
afterEach(async () => { mocks.视图中 = false; await 开板(false); vi.unstubAllEnvs(); });

describe("老订单提成待定：取数", () => {
  it("结清还没选的才列；在推、已选过、回收站不列；带名称、负责人、日期、金额、差什么", async () => {
    const 能固定 = await 备({ 前: 3000 });
    const 缺价 = await 备({ 底价: false, 前: 2000 });
    await 备({ result: "" });
    await 备({ commissionOfflinePendingAt: null });
    await 备({ commissionOfflinePendingAt: null, commissionOfflineSettledAt: 现在 });
    await 备({ deletedAt: 现在 });
    const 组 = (await 待办(财))!.老订单!;
    expect(组.总数).toBe(2);
    expect(组.行.map((r) => r.id)).toEqual([能固定, 缺价]);
    expect(组.行[0]).toMatchObject({ 客户: "编造客户", 项目: "编造订单", 提人: "测试销售甲", 金额: 120000, 币种: "CNY", 签约日: null, 会固定: true, 差什么: [] });
    expect(组.行[0].结清日).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(组.行[1].会固定).toBe(false);
    expect(组.行[1].差什么.join()).toContain("没填");
  });

  it("负责人、销售管理一条都不下发；系统管理员看得到", async () => {
    await 备();
    for (const u of [乙, 经理]) {
      expect(await 翻(u)).toBeNull();
      expect(await 待办(u)).toBeNull();
    }
    expect((await 翻(管))!.总数).toBe(1);
  });

  it("打不开项目的财务不下发", async () => {
    await 备();
    await 打不开的财务();
    expect((await 翻(财))?.行 ?? []).toEqual([]);
  });

  it("超过一页：只带 50 条，总数照实，翻页拿到余下的；别的待办不受影响", async () => {
    for (let i = 0; i < 53; i++) await 备({ 底价: false, 前: 100000 - i });
    const 数 = (await 待办(财))!;
    expect(数.老订单).toMatchObject({ 总数: 53, 页: 1, 每页: 50 });
    expect(数.老订单!.行).toHaveLength(50);
    expect((await 翻(财, 2))!.行).toHaveLength(3);
    expect((await 翻(财, 9))!.页).toBe(2);
  });
});

describe("老订单提成待定：批量选", () => {
  it("系统算：成了、没固定差什么、失败互不影响；重复点按已经选过回", async () => {
    const 甲 = await 备();
    const 缺价 = await 备({ 底价: false });
    const 在推 = await 备({ result: "" });
    const r = await 批(财, [甲, "没有这个", 缺价, 在推]);
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.map((x) => x.结果)).toEqual(["成了", "失败", "没固定", "失败"]);
    expect(r.结果[2].说明).toContain("没填");
    expect((await 读(甲)).commissionOfflinePendingAt).toBeNull();
    expect(await 固定于(甲)).not.toBeNull();
    expect(await 结果们(批(财, [甲, 缺价]))).toEqual(["已经选过", "已经选过"]);
    expect(await prisma.auditLog.count({ where: { action: "commission-pending-system" } })).toBe(2);
  });

  it("两人同时点同一批：每单只判一次，不报错", async () => {
    const ids = [await 备(), await 备()];
    mocks.user = { ...财 };
    const [a, b] = await 以(财, () => Promise.all([批量判项目提成待判定(ids, "线下"), 批量判项目提成待判定(ids, "线下")]));
    if (!a.ok || !b.ok) throw new Error("不该整批拒");
    const 全 = [...a.结果, ...b.结果].map((x) => x.结果);
    expect(全.filter((x) => x === "成了")).toHaveLength(2);
    expect(全.filter((x) => x === "已经选过")).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { action: "commission-pending-offline" } })).toBe(2);
  });

  it("超过 50、没权、看别人视角：整批拒，一单不动", async () => {
    const id = await 备();
    expect(await 批(财, [id, ...Array.from({ length: 50 }, (_, i) => `x${i}`)])).toMatchObject({ ok: false, error: "一次最多选 50 单" });
    for (const u of [乙, 经理]) expect(await 批(u, [id])).toEqual({ ok: false, error: 只有财务能判话 });
    mocks.视图中 = true;
    await expect(批(财, [id])).rejects.toThrow("别人的视角");
    expect((await 读(id)).commissionOfflinePendingAt).not.toBeNull();
  });

  it("打不开的财务批量选：失败，回不在了，不动库", async () => {
    const id = await 备();
    await 打不开的财务();
    const r = await 批(财, [id]);
    expect(r).toEqual({ ok: true, 结果: [{ id, 结果: "失败", 说明: 不在话 }] });
    expect((await 读(id)).commissionOfflinePendingAt).not.toBeNull();
  });

  it("批量通知：负责人和直属上级各合成一条，写 N 单和前几个项目名", async () => {
    const ids: string[] = [];
    for (const n of ["一", "二", "三", "四"]) ids.push(await 备({ 名: `编造订单${n}` }));
    await 批(财, ids, "线下");
    for (const u of [乙, 经理]) {
      const 们 = await 通知(u.id);
      expect(们).toHaveLength(1);
      expect(们[0].title).toBe("4 单提成已选「线下已结清」");
      expect(们[0].body).toContain("「编造订单一」「编造订单二」「编造订单三」等");
      expect(们[0].body).not.toContain("编造订单四");
    }
  });

  it("批量里只成一单：通知照单个的发", async () => {
    const id = await 备();
    await 批(财, [id], "线下");
    expect((await 通知(乙.id)).map((n) => n.title)).toEqual(["项目「编造订单」提成已选「线下已结清」"]);
  });
});

const 配口径 = async (v: object, 项们?: object[]) => {
  await 写能力开关("settle-pick", true); 清能力缓存(); await 载入能力开关();
  await setSetting("entCommissionRatesByUser", { [乙.id]: v });
  if (项们) await setSetting("entCommissionFormulaByUser", { [乙.id]: { 版本: 1, 行: [{ 比例: 10, 项们 }], 下限: null, 上限: null } });
  清();
};
const 公式项 = [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }];
const 未确认 = { settleStatus: null, settleConfirmedAt: null } as never;
const 没填结算 = { settleStatus: null, settleAmount: null, settleCurrency: null, settleConfirmedAt: null } as never;

describe("老订单提成待定：列表的会固定 = 选完真固定", () => {
  afterEach(async () => { await 写能力开关("settle-pick", false); 清能力缓存(); });
  /** 回列表上的差什么和选完的提示 */
  const 对 = async (id: string, 会: boolean, 谁选: 人 = 财) => {
    const 行 = (await 翻(谁选))!.行.find((r) => r.id === id)!;
    const r = await 批(谁选, [id]);
    if (!r.ok) throw new Error(r.error);
    expect(!!(await 固定于(id))).toBe(会);
    expect(行.会固定).toBe(会);
    return { 差: 行.差什么.join("；"), 提示: r.结果[0].说明 ?? "" };
  };

  it("结算金额口径、比例配了、已确认：会固定", async () => {
    await 配口径({ 口径: "结算金额", 结算金额比例: 5 });
    expect((await 对(await 备({ 底价: false }), true)).差).toBe("");
  });
  it("公式口径、都齐、已确认：会固定，系统管理员选也一样", async () => {
    await 配口径({ 口径: "公式" }, 公式项);
    expect((await 对(await 备(), true)).差).toBe("");
    expect((await 对(await 备(), true, 管)).差).toBe("");
  });
  it("底价口径对照：都齐会固定，没底价不固定", async () => {
    await 对(await 备(), true);
    expect((await 对(await 备({ 底价: false }), false)).差).toContain("没填");
  });
  it("公海单：财务看得到也判得了", async () => {
    await 对(await 备({ pooledAt: 现在 }), true);
  });
  it("结算金额口径、比例配了、没确认或没填结算：只差结算确认，不说比例没配", async () => {
    await 配口径({ 口径: "结算金额", 结算金额比例: 5 });
    for (const x of [未确认, 没填结算]) {
      const { 差, 提示 } = await 对(await 备({ 底价: false, ...(x as object) }), false);
      for (const 话 of [差, 提示]) { expect(话).toContain("结算还没确认"); expect(话).not.toContain("比例还没配"); }
    }
  });
  it("结算金额口径、比例没配：照说没配", async () => {
    await 配口径({ 口径: "结算金额" });
    for (const x of [{}, 没填结算 as object]) expect((await 对(await 备({ 底价: false, ...x }), false)).差).toContain("比例还没配");
  });
  it("公式口径、没确认：只差结算确认，不叫人撤销确认", async () => {
    await 配口径({ 口径: "公式" }, 公式项);
    const { 差, 提示 } = await 对(await 备(未确认 as object), false);
    for (const 话 of [差, 提示]) { expect(话).toContain("结算还没确认"); expect(话).not.toContain("撤销"); }
  });
});

describe("老订单提成待定：谁看得到、通知怎么写", () => {
  it("设了只看某人的财务：列表不下发，批量整批拒", async () => {
    const id = await 备();
    await setSetting(只看某人键, { [财.id]: 乙.id });
    清();
    expect(await 翻(财)).toBeNull();
    expect(await 批(财, [id])).toEqual({ ok: false, error: 只有财务能判话 });
  });

  it("看别人视角读列表：按被看的人给（财务有、销售没有），不动库", async () => {
    const id = await 备();
    mocks.视图中 = true; // 视角下 requireUser 回的是被看的人
    expect((await 翻(财))!.总数).toBe(1);
    expect(await 翻(乙)).toBeNull();
    expect((await 读(id)).commissionOfflinePendingAt).not.toBeNull();
  });

  it("系统管理员批量选：合并通知不写成财务确认", async () => {
    await 批(管, [await 备(), await 备()], "线下");
    const [n] = await 通知(乙.id);
    expect(n.body).toContain("这些单提成已在线下结清");
    expect(n.body).not.toContain("财务");
  });
});
