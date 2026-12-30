/**
 * 金额第二刀「发票组」（1215A-27）：
 *   ① 结算确认后发票只能作废 + 新增（系统管理员也走作废）
 *   ② 录过发票、有效的全作废后合计是 0，不退回手填数；从没录过发票手填入口还在、要原因
 *   ⑤ 录 / 改发票超过可开票金额 = 只提醒、不拦
 *   ⑦ 发票号码必填 + 查重：同项目同号拦；跨订单要首次声明「含几个订单」，没声明拦、声明的按整张票金额控总额；作废不算；两人同时录先到为准（库层）
 * 测试数据都是编的；时间一律用注入的固定毫秒数，不依赖今天的日期。⑥（币种算比例）在 ent-settle-card-base.test.ts。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 已开票合计of, 确认后不能改话, 发票号码要填话, 本项目同号话, 同号没声明话, 同号订单满话, 同号币种不同话, 同号超整张话, 同号被引用话, 同号声明不能改话, 已开票跟发票走话 } from "@/lib/project/proof-rules";
import { 改开票要原因话 } from "@/lib/project/settle-words";
import { 口径, 列发票, 建发票, 改发票, 作废发票, 改写已开票列, 已开票合计们of, 发票已开票合计 } from "@/packs/finance/lib/proof-db";
import { 改已开票金额 } from "@/packs/finance/lib/settle-write";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
let 项目甲 = "", 项目乙 = "", 项目丙 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));
const 口径原 = { ...口径 };

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 票 = (号: string, 补: Record<string, unknown> = {}) => ({ amount: 1000, currency: "CNY", invoiceDate: 某日, invoiceNo: 号, ...补 });
const 录 = async (项目: string, 号: string, 补: Record<string, unknown> = {}) => {
  // 核对过: true = 财务看过清单再存：先取服务端随清单下发的指纹，再带着它提交（真界面就是这样走的）
  const { 核对过, ...余 } = 补;
  const 提 = (额外: Record<string, unknown> = {}) => 以(财务, () => 建发票({ ...财务 }, 项目, 票(号, { ...余, ...额外 })));
  if (!核对过) return 提();
  const 探 = (await 提({ crossChecked: "探" })) as { 核对指纹?: string };
  return 提(探.核对指纹 ? { crossChecked: 探.核对指纹 } : {});
};
const 造项目 = async (名: string, 补: Record<string, unknown> = {}) => {
  const c = await prisma.customer.create({ data: { name: `编造客户${名}`, phone: `139000000${Math.floor(Math.random() * 90) + 10}`, salesOwnerId: 销售.id } });
  return (await prisma.project.create({ data: { name: `编造订单${名}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 5000, contractCurrency: "CNY", ...补 } })).id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(口径, 口径原);
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  项目甲 = await 造项目("甲");
  项目乙 = await 造项目("乙");
  项目丙 = await 造项目("丙");
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); Object.assign(口径, 口径原) });
afterAll(async () => { await prisma.$disconnect(); });

describe("① 结算确认后发票只能作废 + 新增", () => {
  it("没确认：能改；确认后：财务、系统管理员都不能改（同一句话），能作废、能新增；作废 + 新增后合计对", async () => {
    const a = await 录(项目甲, "A1");
    if (!a.ok) throw new Error("x");
    expect((await 以(财务, () => 改发票({ ...财务 }, a.id, 票("A1", { amount: 800, amountReason: "金额录错了" })))).ok).toBe(true);
    await prisma.project.update({ where: { id: 项目甲 }, data: { settleStatus: "已确认" } });
    for (const u of [财务, 管]) expect(await 以(u, () => 改发票({ ...u }, a.id, 票("A1", { amount: 700 }))), u.name).toEqual({ ok: false, error: 确认后不能改话 });
    expect((await prisma.entProjectInvoice.findUnique({ where: { id: a.id } }))!.amount).toBe(800);
    expect((await 以(管, () => 作废发票({ ...管 }, a.id, "开错了"))).ok).toBe(true);
    expect(await 录(项目甲, "A2", { amount: 650 })).toMatchObject({ ok: true, 合计: { 数: 650, 来源: "发票" } });
  });
  it("卡数据里给界面的旗：确认后「改」不摆、作废还在（纯函数）", async () => {
    const { 发票行按钮 } = await import("@/lib/project/proof-card");
    expect(发票行按钮(true, false, true)).toMatchObject({ 改: false, 作废: true, 传附件: true });
    expect(发票行按钮(true, false)).toMatchObject({ 改: true, 作废: true });
    expect(发票行按钮(true, true, false)).toMatchObject({ 改: false, 作废: false });
  });
});

describe("② 唯一一张发票作废后，合计不退回手填数", () => {
  it("纯函数：录过又作废光 = 0（来源 发票、手填原值带着）；从没录过 = 手填；有作废也有有效 = 只算有效", () => {
    expect(已开票合计of(500, [], "CNY", true, 1)).toMatchObject({ 数: 0, 币种: "CNY", 来源: "发票", 手填: 500, 有效发票数: 0, 需核对: false, 分币种: [] });
    expect(已开票合计of(500, [], "CNY", true, 0)).toMatchObject({ 数: 500, 来源: "手填" });
    expect(已开票合计of(500, [{ amount: 30, currency: "CNY" }], "CNY", true, 2)).toMatchObject({ 数: 30, 来源: "发票" });
    // 不录金额口径：发票没有金额，作废了也一律是手填数
    expect(已开票合计of(500, [], "CNY", false, 1)).toMatchObject({ 数: 500, 来源: "手填" });
  });
  it("整条路径：作废后列发票 / 开票页读取 / 改写已开票列 / 结算对账都是 0；手填原值留在库里", async () => {
    await prisma.project.update({ where: { id: 项目甲 }, data: { invoicedAmount: 500, settleStatus: "已确认", settleAmount: 900, settleCurrency: "CNY" } });
    const a = await 录(项目甲, "A1", { amount: 300 });
    if (!a.ok) throw new Error("x");
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了")))).toMatchObject({ ok: true, 合计: { 数: 0, 来源: "发票", 手填: 500 } });
    expect(await 以(财务, () => 列发票(财务, 项目甲))).toMatchObject({ ok: true, 合计: { 数: 0, 来源: "发票" } });
    const 行 = [{ id: 项目甲, invoicedAmount: 500, currency: "CNY", contractCurrency: "CNY" }];
    expect((await 已开票合计们of(行)).get(项目甲)).toMatchObject({ 数: 0, 来源: "发票" });
    expect((await 改写已开票列(行))[0]).toMatchObject({ invoicedAmount: 0, 已开币种: "CNY" });
    expect(await prisma.$transaction((tx) => 发票已开票合计(tx as never, { id: 项目甲, invoicedAmount: 500, currency: "CNY", contractCurrency: "CNY" }))).toMatchObject({ 数: 0 });
    expect((await prisma.project.findUnique({ where: { id: 项目甲 } }))!.invoicedAmount).toBe(500);
    // 作废光之后，手填总数入口不再退回：对账按 0 比，已开票金额跟发票走
    expect(await 以(财务, () => 改已开票金额({ ...财务 }, 项目甲, 80, undefined, "补一笔", new Date(T0)))).toEqual({ ok: false, error: 已开票跟发票走话 });
  });
});

describe("③ 没录过发票前，手填总数入口还在、要原因", () => {
  it("确认后、从没录过发票：不写原因拦、写了能改；留痕带原因", async () => {
    await prisma.project.update({ where: { id: 项目乙 }, data: { settleStatus: "已确认", settleAmount: 900, settleCurrency: "CNY", invoicedAmount: 100 } });
    const 看 = { 已开票金额: 100, 结算金额: 900 };
    expect(await 以(财务, () => 改已开票金额({ ...财务 }, 项目乙, 250, 看, undefined, new Date(T0)))).toEqual({ ok: false, error: 改开票要原因话 });
    expect(await 以(财务, () => 改已开票金额({ ...财务 }, 项目乙, 250, 看, "   ", new Date(T0)))).toEqual({ ok: false, error: 改开票要原因话 });
    expect(await 以(财务, () => 改已开票金额({ ...财务 }, 项目乙, 250, 看, "客户补开", new Date(T0)))).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUnique({ where: { id: 项目乙 } }))!.invoicedAmount).toBe(250);
    expect((await prisma.auditLog.findFirst({ where: { entityId: 项目乙, action: "settle-invoiced" } }))!.detail).toContain("客户补开");
  });
});

describe("⑤ 超开提醒：录 / 改都提醒，不拦", () => {
  it("同币种合计超过可开票金额：保存成功且带一句提醒；没超没有；改到超也提醒；币种不同不提醒", async () => {
    const 没超 = await 录(项目甲, "A1", { amount: 4000 });
    expect(没超).toMatchObject({ ok: true });
    expect(没超.ok && 没超.提醒).toBeFalsy();
    const 超 = await 录(项目甲, "A2", { amount: 1500 });
    expect(超).toMatchObject({ ok: true, 合计: { 数: 5500 }, 提醒: expect.stringContaining("超过可开票金额") });
    expect(await prisma.entProjectInvoice.count({ where: { projectId: 项目甲 } })).toBe(2);
    const 改 = await 以(财务, () => 改发票({ ...财务 }, (超 as { id: string }).id, 票("A2", { amount: 900, amountReason: "金额录错了" })));
    expect(改.ok && 改.提醒).toBeFalsy();
    expect(await 以(财务, () => 改发票({ ...财务 }, (超 as { id: string }).id, 票("A2", { amount: 2000, amountReason: "金额录错了" })))).toMatchObject({ ok: true, 提醒: expect.stringContaining("超过") });
    // 只录了美元发票的人民币合同：币种对不上，不提醒
    const 美 = await 录(项目乙, "U1", { amount: 999999, currency: "USD" });
    expect(美.ok && 美.提醒).toBeFalsy();
  });
});

describe("⑦ 发票号码必填 + 查重", () => {
  it("没写号码拦；全角 / 小写 / 空格和已有的算同一个号", async () => {
    expect(await 以(财务, () => 建发票({ ...财务 }, 项目甲, { amount: 5, currency: "CNY", invoiceDate: 某日 }))).toEqual({ ok: false, error: 发票号码要填话 });
    expect((await 录(项目甲, "ab12")).ok).toBe(true);
    expect(await 录(项目甲, " ＡＢ 12 ")).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
  });
  it("同项目同号拦；作废后同号可以再录；改发票改成同项目已有的号也拦", async () => {
    const a = await 录(项目甲, "A1");
    if (!a.ok) throw new Error("x");
    expect(await 录(项目甲, "A1")).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
    const b = await 录(项目甲, "A2");
    if (!b.ok) throw new Error("x");
    expect(await 以(财务, () => 改发票({ ...财务 }, b.id, 票("A1")))).toMatchObject({ ok: false, error: expect.stringContaining(本项目同号话) });
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).ok).toBe(true);
    expect((await 录(项目甲, "A1")).ok).toBe(true);
    expect((await 以(财务, () => 改发票({ ...财务 }, b.id, 票("A2", { amount: 7, amountReason: "金额录错了" })))).ok).toBe(true);
  });
  it("跨订单：第一次没声明含几个订单 → 另一个订单录同号被拦；作废了第一张就不算", async () => {
    const a = await 录(项目甲, "X1");
    if (!a.ok) throw new Error("x");
    expect(await 录(项目乙, "X1")).toMatchObject({ ok: false, error: expect.stringContaining(同号没声明话) });
    expect(await prisma.entProjectInvoice.count({ where: { projectId: 项目乙 } })).toBe(0);
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).ok).toBe(true);
    expect((await 录(项目乙, "X1")).ok).toBe(true);
  });
  it("跨订单声明：第一次声明含 2 单 + 整张 1500；第二单录 500 过、再录第三单被订单数拦；金额合计超整张被拦；币种不同被拦", async () => {
    const a = await 录(项目甲, "Y1", { amount: 1000, orderCount: 2, invoiceTotal: 1500 });
    expect(a).toMatchObject({ ok: true });
    expect(await 录(项目乙, "Y1", { amount: 600 })).toMatchObject({ ok: false, error: expect.stringContaining(同号超整张话) });
    expect(await 录(项目乙, "Y1", { amount: 500, currency: "USD" })).toMatchObject({ ok: false, error: expect.stringContaining(同号币种不同话) });
    const b = await 录(项目乙, "Y1", { amount: 500, 核对过: true });
    expect(b).toMatchObject({ ok: true });
    expect(await 录(项目丙, "Y1", { amount: 1 })).toMatchObject({ ok: false, error: expect.stringContaining(同号订单满话) });
    const 行 = await prisma.entProjectInvoice.findMany({ where: { invoiceNo: "Y1" }, orderBy: { createdAt: "asc" } });
    expect(行.map((r) => [r.noHead, r.orderCount, r.invoiceTotal])).toEqual([[1, 2, 1500], [null, 2, 1500]]);
  });
  it("声明本身的校验：整张票金额必填、不能小于本行、含几单要 ≥ 2", async () => {
    expect((await 录(项目甲, "Z1", { orderCount: 2 })).ok).toBe(false);
    expect((await 录(项目甲, "Z1", { orderCount: 2, invoiceTotal: 10 })).ok).toBe(false);
    expect((await 录(项目甲, "Z1", { orderCount: 1, invoiceTotal: 5000 })).ok).toBe(false);
    expect((await 录(项目甲, "Z1", { orderCount: 2.5, invoiceTotal: 5000 })).ok).toBe(false);
    expect((await 录(项目甲, "Z1", { orderCount: 2, invoiceTotal: 5000 })).ok).toBe(true);
  });
  it("一张发票分给两单、其中一单在回收站：整张作废被拒并说明，一行都不动", async () => {
    const a = await 录(项目甲, "Y9", { amount: 1000, orderCount: 2, invoiceTotal: 2000 });
    const b = await 录(项目乙, "Y9", { amount: 1000, 核对过: true });
    if (!a.ok || !b.ok) throw new Error("x");
    for (const k of ["multi-contract", "finance-board"] as const) await 写能力开关(k, true);
    清能力缓存(); await 载入能力开关();
    await prisma.project.update({ where: { id: 项目乙 }, data: { deletedAt: new Date(T0) } });
    expect(await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).toMatchObject({ ok: false, error: expect.stringContaining("在回收站") });
    expect((await prisma.entProjectInvoice.findUnique({ where: { id: a.id } }))?.voidedAt).toBeNull();
  });

  it("首张作废：声明留着，最早的下一张提成首张；全作废后号码重新自由", async () => {
    const a = await 录(项目甲, "Y1", { amount: 1000, orderCount: 3, invoiceTotal: 3000 });
    const b = await 录(项目乙, "Y1", { amount: 1000, 核对过: true });
    if (!a.ok || !b.ok) throw new Error("x");
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了"))).ok).toBe(true);
    expect((await prisma.entProjectInvoice.findUnique({ where: { id: b.id } }))).toMatchObject({ noHead: 1, orderCount: 3, invoiceTotal: 3000 });
    // 新首张还管着：丙再录同号，过
    expect((await 录(项目丙, "Y1", { amount: 500, 核对过: true })).ok).toBe(true);
    // 甲作废过的那张不算：甲再录同号，订单数 3 = 乙、丙、甲，金额合计 1900 不超 3000，过
    expect((await 录(项目甲, "Y1", { amount: 400, 核对过: true })).ok).toBe(true);
  });
  it("改发票号码不变：别的订单在用同号时改含几单 / 整张金额被拒，话里带订单清单", async () => {
    const a = await 录(项目甲, "D1", { amount: 1000, orderCount: 2, invoiceTotal: 1500 });
    const b = await 录(项目乙, "D1", { amount: 500, 核对过: true });
    if (!a.ok || !b.ok) throw new Error("x");
    const r = await 以(财务, () => 改发票({ ...财务 }, b.id, 票("D1", { amount: 500, orderCount: 3, invoiceTotal: 1500 })));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(同号声明不能改话) });
    expect((r as { error: string }).error).toContain("编造订单甲");
  });
  it("改发票换号码：首张被别的订单引用时不能换号；普通换号按新号码重判；号码不变改金额也控整张总额", async () => {
    const a = await 录(项目甲, "H1", { amount: 1000, orderCount: 2, invoiceTotal: 1500 });
    const b = await 录(项目乙, "H1", { amount: 500, 核对过: true });
    if (!a.ok || !b.ok) throw new Error("x");
    expect(await 以(财务, () => 改发票({ ...财务 }, a.id, 票("H9", { amount: 1000 })))).toEqual({ ok: false, error: 同号被引用话 });
    expect(await 以(财务, () => 改发票({ ...财务 }, b.id, 票("H1", { amount: 600 })))).toMatchObject({ ok: false, error: expect.stringContaining(同号超整张话) });
    expect((await 以(财务, () => 改发票({ ...财务 }, b.id, 票("H1", { amount: 450, amountReason: "金额录错了" })))).ok).toBe(true);
    // 乙换成一个没人用的新号：它自己成首张
    expect((await 以(财务, () => 改发票({ ...财务 }, b.id, 票("H2", { amount: 450 })))).ok).toBe(true);
    expect((await prisma.entProjectInvoice.findUnique({ where: { id: b.id } }))).toMatchObject({ invoiceNo: "H2", noHead: 1, orderCount: null });
    // 乙换成甲的号 H1（甲首张已声明含 2 单）→ 过且抄声明
    const 探 = (await 以(财务, () => 改发票({ ...财务 }, b.id, 票("H1", { amount: 400, amountReason: "金额录错了" })))) as { ok: boolean; 核对指纹?: string };
    expect(探).toMatchObject({ ok: false, 需核对: expect.any(Array) });
    expect((await 以(财务, () => 改发票({ ...财务 }, b.id, 票("H1", { amount: 400, crossChecked: 探.核对指纹, amountReason: "金额录错了" })))).ok).toBe(true);
    // 老发票（没有号码）改的时候也要补号码
    const 老 = await prisma.entProjectInvoice.create({ data: { projectId: 项目丙, amount: 5, currency: "CNY", invoiceDate: new Date(T0) } });
    expect(await 以(财务, () => 改发票({ ...财务 }, 老.id, { amount: 6, currency: "CNY", invoiceDate: 某日 }))).toEqual({ ok: false, error: 发票号码要填话 });
    expect((await 以(财务, () => 改发票({ ...财务 }, 老.id, 票("OLD1", { amount: 6, amountReason: "金额录错了" })))).ok).toBe(true);
  });
  it("库层：绕过代码直接写库，同项目同号、同号两个首张都被唯一索引挡下；作废的、没号码的不占位", async () => {
    const 写 = (projectId: string, invoiceNo: string | null, 补: Record<string, unknown> = {}) => prisma.entProjectInvoice.create({ data: { projectId, currency: "CNY", invoiceNo, ...补 } });
    await 写(项目甲, "D1", { noHead: 1 });
    await expect(写(项目甲, "D1")).rejects.toMatchObject({ code: "P2002" });
    await expect(写(项目乙, "D1", { noHead: 1 })).rejects.toMatchObject({ code: "P2002" });
    await 写(项目乙, "D1"); // 不是首张（后到的）可以进，是否放行由代码按声明判
    await 写(项目甲, null); await 写(项目甲, null); // 老发票没有号码，不冲突
    await 写(项目丙, "D1", { voidedAt: new Date(T0), noHead: 1 }); // 作废的不占位
    expect(await prisma.entProjectInvoice.count({ where: { invoiceNo: "D1" } })).toBe(3);
  });
  it("两人同时录同一个新号码（不同订单、都没声明）：整条路径只成一张，后到的被拦", async () => {
    const [甲, 乙] = await Promise.all([录(项目甲, "R1"), 录(项目乙, "R1")]);
    expect([甲, 乙].filter((x) => x.ok)).toHaveLength(1);
    expect(await prisma.entProjectInvoice.count({ where: { invoiceNo: "R1" } })).toBe(1);
    const 败 = [甲, 乙].find((x) => !x.ok)!;
    expect(败).toMatchObject({ ok: false });
  });
  it("两人同时录同号、同一个项目：只成一张", async () => {
    const [甲, 乙] = await Promise.all([录(项目甲, "R2"), 录(项目甲, "R2")]);
    expect([甲, 乙].filter((x) => x.ok)).toHaveLength(1);
    expect(await prisma.entProjectInvoice.count({ where: { invoiceNo: "R2" } })).toBe(1);
  });
});
