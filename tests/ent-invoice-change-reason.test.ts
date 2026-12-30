/** 改发票金额必须先填原因（T-0751，E-1492）：服务端拦、留痕、两人同时改、发票卡取最近一次原因。数据都是编的 */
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
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 建发票, 改发票, 作废发票 } from "@/packs/finance/lib/proof-db";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 权限组织 } from "@/lib/enterprise/org";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人;
let 项目甲 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000011", salesOwnerId: 销售.id } });
  项目甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });


const 票 = (补: Record<string, unknown> = {}) => ({ amount: 1000, currency: "CNY", invoiceDate: 某日, invoiceNo: "R1", ...补 });
const 造票 = async () => { const r = await 以(财务, () => 建发票({ ...财务 }, 项目甲, 票())); if (!r.ok) throw new Error(r.error); return r.id; };
const 改 = (id: string, 补: Record<string, unknown>, u: 人 = 财务) => 以(u, () => 改发票({ ...u }, id, 票(补)));
const 库里 = (id: string) => prisma.entProjectInvoice.findUniqueOrThrow({ where: { id } });
const 改记 = () => prisma.auditLog.findMany({ where: { action: "invoice-update" }, orderBy: { at: "asc" } });

describe("改发票金额必须先填原因（T-0751，E-1492）", () => {
  it("金额变了、币种变了、差 1 分：没原因都拒，库里不变、没留痕", async () => {
    const id = await 造票();
    for (const 补 of [{ amount: 800 }, { currency: "USD" }, { amount: 1000.01 }, { amount: 999.99 }, { amount: 800, amountReason: "   " }]) expect(await 改(id, 补), JSON.stringify(补)).toEqual({ ok: false, error: "改发票金额要写原因；没看到选原因的地方，请刷新页面再改" });
    for (const 因 of ["随便写的", "其他原因", "其他原因： ", `其他原因：${"字".repeat(51)}`, "字".repeat(201), 5]) expect((await 改(id, { amount: 800, amountReason: 因 })).ok, String(因)).toBe(false);
    expect(await 库里(id)).toMatchObject({ amount: 1000, currency: "CNY" });
    expect(await 改记()).toHaveLength(0);
  });
  it("金额没变：只改号码、日期不用原因；多带了原因也不当成改金额记", async () => {
    const id = await 造票();
    expect((await 改(id, { invoiceNo: "R2" })).ok).toBe(true);
    expect((await 改(id, { invoiceNo: "R2", invoiceDate: 北京日(new Date(T0 + 86400_000)) })).ok).toBe(true);
    expect((await 改(id, { invoiceNo: "R3", amountReason: "金额录错了" })).ok).toBe(true);
    const 记 = await 改记();
    expect(记).toHaveLength(3);
    for (const r of 记) expect(JSON.parse(r.detail!)).not.toHaveProperty("原因");
  });
  it("带了原因能改；操作记录写清谁、从多少改到多少、原因；其他原因写的话照存", async () => {
    const id = await 造票();
    expect((await 改(id, { amount: 800, amountReason: "金额录错了" })).ok).toBe(true);
    expect((await 改(id, { amount: 800, currency: "USD", amountReason: `其他原因： ${"字".repeat(50)} ` })).ok).toBe(true);
    expect(await 库里(id)).toMatchObject({ amount: 800, currency: "USD" });
    const [一, 二] = await 改记();
    expect(一.userName).toBe("测试财务甲");
    expect(一.summary).toMatch(/R1.*1,000.*→.*800.*原因：金额录错了/);
    expect(JSON.parse(一.detail!)).toMatchObject({ 改前: { amount: 1000, currency: "CNY" }, 改后: { amount: 800, currency: "CNY" }, 原因: "金额录错了" });
    expect(JSON.parse(二.detail!)).toMatchObject({ 改前: { currency: "CNY" }, 改后: { currency: "USD" }, 原因: `其他原因：${"字".repeat(50)}` });
  });
  it("两人同时改：后保存的人看到的旧金额已不对 = 不存，提示先看最新的；对得上照常", async () => {
    const id = await 造票();
    const 旧 = { prevAmount: 1000, prevCurrency: "CNY", amountReason: "金额录错了" };
    const 俩 = await Promise.all([改(id, { ...旧, amount: 800 }), 改(id, { ...旧, amount: 700 })]);
    expect(俩.filter((r) => r.ok)).toHaveLength(1);
    expect(俩.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("刚被别人改过金额") });
    const 现 = (await 库里(id)).amount;
    // 只想改日期的人手里还是旧金额：也不许把金额悄悄改回去
    expect(await 改(id, { prevAmount: 1000, prevCurrency: "CNY" })).toMatchObject({ ok: false, error: expect.stringContaining("刚被别人改过金额") });
    expect((await 库里(id)).amount).toBe(现);
    expect((await 改(id, { prevAmount: 现, prevCurrency: "CNY", amount: 600, amountReason: "金额录错了" })).ok).toBe(true);
  });
  it("结算已确认照旧不能改（带原因也不行）；销售带原因也不能改", async () => {
    const id = await 造票();
    expect((await 改(id, { amount: 1, amountReason: "金额录错了" }, 销售)).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目甲 }, data: { settleStatus: "已确认" } });
    expect((await 改(id, { amount: 1, amountReason: "金额录错了" })).ok).toBe(false);
    expect((await 库里(id)).amount).toBe(1000);
  });
  it("发票卡给最近一次改金额的原因：负责人也看得到；后来只改号码不冲掉；没改过的没有", async () => {
    const id = await 造票();
    const 乙 = await 以(财务, () => 建发票({ ...财务 }, 项目甲, 票({ invoiceNo: "R9" })));
    if (!乙.ok) throw new Error(乙.error);
    await 改(id, { amount: 900, amountReason: "金额录错了" });
    await 改(id, { amount: 800, amountReason: "其他原因：客户少付" });
    await 改(id, { amount: 800, invoiceNo: "R2" });
    for (const u of [财务, 销售]) {
      const 卡 = await 以(u, async () => 凭证卡数据of({ ...u }, await 权限组织(), { ...(await prisma.project.findUniqueOrThrow({ where: { id: 项目甲 } })), 已加入: [] }));
      const 条 = new Map(卡!.发票卡.发票们.map((i) => [i.id, i]));
      expect(条.get(id)!.改金额, u.name).toMatchObject({ 人: "测试财务甲", 原因: "其他原因：客户少付", 前: { amount: 900, currency: "CNY" }, 后: { amount: 800, currency: "CNY" } });
      expect(条.get(乙.id)!.改金额 ?? null).toBeNull();
    }
    expect((await 以(财务, () => 作废发票({ ...财务 }, id, "开错了"))).ok).toBe(true);
  });
});

describe("只改整张票金额也要选原因（T-0751 审后）", () => {
  const 共 = { orderCount: 3, invoiceTotal: 3000 };
  const 造共票 = async () => { const r = await 以(财务, () => 建发票({ ...财务 }, 项目甲, 票(共))); if (!r.ok) throw new Error(r.error); return r.id; };
  const 卡条 = (u: 人, id: string) => 以(u, async () => (await 凭证卡数据of({ ...u }, await 权限组织(), { ...(await prisma.project.findUniqueOrThrow({ where: { id: 项目甲 } })), 已加入: [] }))!.发票卡.发票们.find((i) => i.id === id)!);

  it("没原因拒、话里说的是整张票金额；带了原因存，留痕写整张票从多少到多少；没变不要原因", async () => {
    const id = await 造共票();
    const 拒 = "要写原因；没看到选原因的地方，请刷新页面再改";
    expect(await 改(id, { ...共, invoiceTotal: 3500 })).toEqual({ ok: false, error: `改整张票金额${拒}` });
    expect(await 改(id, { ...共, amount: 900 })).toEqual({ ok: false, error: `改本订单金额${拒}` });
    expect(await 改(id, { ...共, amount: 900, invoiceTotal: 3500 })).toEqual({ ok: false, error: `改本订单金额和整张票金额${拒}` });
    // 去掉声明 = 整张票金额没了，也算变
    expect(await 改(id, {})).toEqual({ ok: false, error: `改整张票金额${拒}` });
    // 换号码的同时改整张票金额也绕不过去
    expect(await 改(id, { ...共, invoiceNo: "R8", invoiceTotal: 3500 })).toEqual({ ok: false, error: `改整张票金额${拒}` });
    expect(await 库里(id)).toMatchObject({ amount: 1000, invoiceTotal: 3000, orderCount: 3, invoiceNo: "R1" });
    expect(await 改记()).toHaveLength(0);
    expect((await 改(id, { ...共, orderCount: 4 })).ok).toBe(true);
    expect((await 改(id, { ...共, invoiceNo: "R2" })).ok).toBe(true);
    expect((await 改(id, { ...共, invoiceNo: "R2", invoiceTotal: 3500, amountReason: "金额录错了" })).ok).toBe(true);
    expect(await 库里(id)).toMatchObject({ amount: 1000, invoiceTotal: 3500 });
    const 记 = await 改记();
    expect(记).toHaveLength(3);
    for (const r of 记.slice(0, 2)) expect(JSON.parse(r.detail!)).not.toHaveProperty("原因");
    expect(记[2].summary).toMatch(/R2.*整张票金额.*3,000.*→.*3,500.*原因：金额录错了/);
    expect(记[2].summary).not.toContain("本订单金额");
    expect(JSON.parse(记[2].detail!)).toMatchObject({ 整张票金额: { 前: 3000, 后: 3500 }, 原因: "金额录错了" });
  });
  it("两人同时改整张票金额：只成一个，另一个提示整张票金额刚被改过；手里是旧整张金额、只改日期也不存", async () => {
    const id = await 造共票();
    const 旧 = { ...共, prevAmount: 1000, prevCurrency: "CNY", prevInvoiceTotal: 3000, amountReason: "金额录错了" };
    const 俩 = await Promise.all([改(id, { ...旧, invoiceTotal: 3500 }), 改(id, { ...旧, invoiceTotal: 4000 })]);
    expect(俩.filter((r) => r.ok)).toHaveLength(1);
    expect(俩.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("整张票金额刚被别人改过") });
    const 现 = (await 库里(id)).invoiceTotal;
    expect(await 改(id, 旧)).toMatchObject({ ok: false, error: expect.stringContaining("整张票金额刚被别人改过") });
    expect((await 库里(id)).invoiceTotal).toBe(现);
    expect((await 改(id, { ...旧, prevInvoiceTotal: 现, invoiceTotal: 5000 })).ok).toBe(true);
  });
  it("发票卡：财务看得到整张票从多少到多少；销售看不到整张金额，只看得到上一条改本订单金额的", async () => {
    const id = await 造共票();
    await 改(id, { ...共, amount: 900, amountReason: "金额录错了" });
    await 改(id, { ...共, amount: 900, invoiceTotal: 3777, amountReason: "和发票票面对不上" });
    expect((await 卡条(财务, id)).改金额).toMatchObject({ 原因: "和发票票面对不上", 整张: { 前: 3000, 后: 3777 } });
    const 销 = await 卡条(销售, id);
    expect(销.改金额).toMatchObject({ 原因: "金额录错了", 前: { amount: 1000 }, 后: { amount: 900 } });
    expect(JSON.stringify(销)).not.toMatch(/3777|3000/);
    await 改(id, { ...共, amount: 800, invoiceTotal: 3888, amountReason: "其他原因：都录错了" });
    const 销二 = await 卡条(销售, id);
    expect(销二.改金额).toMatchObject({ 原因: "其他原因：都录错了", 后: { amount: 800 } });
    expect(JSON.stringify(销二)).not.toMatch(/3777|3888/);
  });
});
