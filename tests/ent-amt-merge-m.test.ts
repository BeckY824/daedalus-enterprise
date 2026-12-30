/**
 * 金额第二刀 M（1214A）：多合同 + 汇率 + 发票凭证三支合一后补的缺口。
 *   一、「已确认」只有一份判断（汇率锁调 proof-rules 的 回款已确认）
 *   二、发票软作废：加三列、原因必填、行和附件留着、不计入合计、列表看得到「已作废」、不能再改 / 再传附件、重复作废不重复留痕
 *   三、有发票的项目，已开票的读者都走发票合计：开票页 SQL 筛选（分页与总数对得上）、合并候选、导入撤回、结算写入
 *   四、开关组合表：每个组合开 / 关的结果
 *   五、数字对拍：同一批项目上，开票页 / 项目详情取数 / 复盘 / 数据页（按展示金额分组）的合同、已开票、已回款一致
 * 测试数据都是编的；时间一律用注入的固定毫秒数，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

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
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 开票条件, 开票按金额开着 } from "@/packs/finance/lib/invoiced-state";
import { 凭证开着, 发票合计生效 } from "@/lib/project/proof-switch";
import { 多合同开着 } from "@/lib/project/contracts-switch";
import { 汇率已锁, 回款汇率可改, 已确认话 } from "@/packs/finance/lib/payment-fx";
import { 回款已确认 } from "@/lib/project/proof-rules";
import { 列发票, 建发票, 改发票, 作废发票, 传凭证附件, 列凭证附件, 改写已开票列, 已开票合计们of, 口径 } from "@/packs/finance/lib/proof-db";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 改已开票金额 } from "@/packs/finance/lib/settle-write";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 按展示金额分组 } from "@/lib/project/order-amount";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
/** 四个开关一起设（多合同、去勾选、凭证、财务管理） */
const 开关们 = async (v: { 财务管理?: boolean; 多合同?: boolean; 去勾选?: boolean; 凭证?: boolean; 回款汇率?: boolean }) => {
  await 写能力开关("finance-mgmt", v.财务管理 ?? false);
  await 写能力开关("multi-contract", v.多合同 ?? false);
  await 写能力开关("invoice-by-amount", v.去勾选 ?? false);
  await 写能力开关("finance-proof", v.凭证 ?? false);
  await 写能力开关("payment-fx", v.回款汇率 ?? false);
  invalidateSettingsCache();
};
const 口径原 = { ...口径 };
const 项目们: Record<string, string> = {};
const 造项目 = async (key: string, data: Record<string, unknown> = {}) => {
  const c = await prisma.customer.create({ data: { name: `编造客户${key}`, phone: `139${String(Object.keys(项目们).length + 1).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: `编造订单${key}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "CNY", ...data } });
  项目们[key] = p.id;
  return p.id;
};
const 发票 = (projectId: string, amount: number, currency = "CNY", extra: Record<string, unknown> = {}) => prisma.entProjectInvoice.create({ data: { projectId, amount, currency, invoiceDate: new Date(T0), createdById: 财务.id, ...extra } });
const 合同行 = (projectId: string, amount: number, currency = "CNY") => prisma.entProjectContract.create({ data: { projectId, kind: "主合同", amount, currency, status: "生效", createdById: 管.id } });
const 回款 = (projectId: string, amount: number, currency = "CNY", fxRate: number | null = null) => prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency, amount, userId: 销售.id, fxRate } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(口径, 口径原);
  for (const k of Object.keys(项目们)) delete 项目们[k];
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); Object.assign(口径, 口径原); });
afterAll(async () => { await prisma.$disconnect(); });

describe("一、「已确认」只有一份判断", () => {
  it("汇率锁和回款已确认同一个结果：只有确认时刻有值也锁（以前要确认人 + 时刻都有才锁）", () => {
    const 行 = { currency: "USD", amount: 10, fxRate: 7 };
    for (const x of [{}, { confirmedAt: null }, { confirmedById: "u1" }, { confirmedAt: new Date(T0) }, { confirmedById: "u1", confirmedAt: new Date(T0) }, { confirmedAt: "" }]) {
      expect(汇率已锁({ ...行, ...x }), JSON.stringify(x)).toBe(回款已确认(x));
    }
    expect(汇率已锁({ ...行, confirmedAt: new Date(T0) })).toBe(true);
    expect(回款汇率可改({ ...行, confirmedAt: new Date(T0) })).toEqual({ ok: false, error: 已确认话 });
  });
});

describe("二、发票软作废", () => {
  const 开 = () => 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
  it("迁移和 schema 都有三列（发票表还没上过任何环境，直接改建表那份）", () => {
    const 迁移 = fs.readFileSync(path.resolve(__dirname, "../migrations/20261215020100-ent-project-invoice.sql"), "utf8");
    const 模型 = fs.readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf8").split("model EntProjectInvoice {")[1].split("\n}")[0];
    for (const 列 of ["voidedAt", "voidedById", "voidReason"]) { expect(迁移).toContain(`"${列}"`); expect(模型).toContain(列); }
  });
  it("作废：原因必填（≤ 200 字）；行和附件留着；不计入合计；列表带「已作废」；重复作废不重复留痕", async () => {
    await 开();
    const id = await 造项目("甲", { invoicedAmount: 500 });
    const a = await 以(财务, () => 建发票({ ...财务 }, id, { amount: 300, currency: "CNY", invoiceDate: 某日, invoiceNo: "M1" }));
    const b = await 以(财务, () => 建发票({ ...财务 }, id, { amount: 200, currency: "CNY", invoiceDate: 某日, invoiceNo: "M2" }));
    if (!a.ok || !b.ok) throw new Error("应能建发票");
    const 传 = await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, { name: "票.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) }));
    expect(传.ok).toBe(true);
    for (const 原因 of ["", "  ", "字".repeat(201)]) expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, 原因))).ok, `原因「${原因.slice(0, 3)}」`).toBe(false);
    expect(await prisma.entProjectInvoice.count({ where: { voidedAt: { not: null } } })).toBe(0);
    const r = await 以(财务, () => 作废发票({ ...财务 }, a.id, "开错了", new Date(T0)));
    expect(r).toMatchObject({ ok: true, 合计: { 数: 200, 来源: "发票", 有效发票数: 1 } });
    const 行 = await prisma.entProjectInvoice.findUnique({ where: { id: a.id } });
    expect(行).toMatchObject({ voidedById: 财务.id, voidReason: "开错了" });
    expect(行!.voidedAt!.getTime()).toBe(T0);
    expect(await prisma.attachment.count({ where: { invoiceId: a.id } })).toBe(1);
    const 列 = await 以(财务, () => 列发票(财务, id));
    if (!列.ok) throw new Error("应能列");
    expect(列.发票们.map((x) => [x.id === a.id, x.已作废, x.附件数])).toEqual([[true, true, 1], [false, false, 0]]);
    expect(列.合计).toMatchObject({ 数: 200, 有效发票数: 1 });
    // 作废后还能看附件，但不能再传
    expect(await 以(财务, () => 列凭证附件(财务, { invoiceId: a.id }))).toMatchObject({ ok: true, 能传: false });
    expect((await 以(财务, () => 传凭证附件({ ...财务 }, { invoiceId: a.id }, { name: "再传.pdf", mime: "application/pdf", 字节: new Uint8Array([9]) }))).ok).toBe(false);
    expect((await 以(财务, () => 改发票({ ...财务 }, a.id, { amount: 1, currency: "CNY", invoiceDate: 某日 }))).ok).toBe(false);
    // 重复作废：当作成功、不改第一次的原因和时刻、不重复留痕
    expect((await 以(财务, () => 作废发票({ ...财务 }, a.id, "客户退票", new Date(T0 + 1000)))).ok).toBe(true);
    expect(await prisma.entProjectInvoice.findUnique({ where: { id: a.id } })).toMatchObject({ voidReason: "开错了" });
    expect(await prisma.auditLog.count({ where: { action: "invoice-void" } })).toBe(1);
    // 全部作废：回到手填数 500
    await 以(财务, () => 作废发票({ ...财务 }, b.id, "重新开具"));
    const 全 = await 以(财务, () => 列发票(财务, id));
    if (!全.ok) throw new Error("应能列");
    // 录过发票、全作废：合计 0，不退回手填数（E-1296 补，1215A-27）；手填原值还带着
    expect(全.合计).toMatchObject({ 数: 0, 来源: "发票", 手填: 500, 有效发票数: 0 });
  });
});

describe("三、有发票的项目，已开票的读者都走发票合计", () => {
  const 开 = () => 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
  /** 甲：发票 400（部分）；乙：只有手填 1000（满）；丙：只有作废的发票、没手填（未开，合计 0）；丁：发票 1000（满）；戊：发票 USD（币种不同）；己：什么都没有 */
  const 造 = async () => {
    const 甲 = await 造项目("甲"); await 发票(甲, 400);
    await 造项目("乙", { invoicedAmount: 1000 });
    const 丙 = await 造项目("丙"); await 发票(丙, 1000, "CNY", { voidedAt: new Date(T0), voidedById: 财务.id, voidReason: "作废" });
    const 丁 = await 造项目("丁"); await 发票(丁, 600); await 发票(丁, 400);
    const 戊 = await 造项目("戊"); await 发票(戊, 1000, "USD");
    await 造项目("己");
  };
  const 读 = async (状态?: string, page = 1, pageSize = 100) => { const r = await 以(财务, () => 读开票页(财务, { 状态, page, pageSize })); if (!r.ok) throw new Error("应放行"); return r; };
  const 名们 = (r: Awaited<ReturnType<typeof 读>>) => r.行.map((x) => x.订单号.replace("编造订单", "")).sort();

  it("开票页筛选：未开 / 已开 / 部分 / 已开满 / 币种不同都按发票合计（手填只在没有有效发票时算）", async () => {
    await 开(); await 造();
    expect(名们(await 读("none"))).toEqual(["丙", "己"]);
    expect(名们(await 读("yes"))).toEqual(["丁", "乙", "戊", "甲"].sort());
    expect(名们(await 读("partial"))).toEqual(["甲"]);
    expect(名们(await 读("full"))).toEqual(["丁", "乙"].sort());
    expect(名们(await 读("currency"))).toEqual(["戊"]);
    const 全 = await 读();
    expect(Object.fromEntries(全.行.map((x) => [x.订单号.replace("编造订单", ""), x.开票?.已开票金额]))).toMatchObject({ 甲: 400, 乙: 1000, 丙: 0, 丁: 1000, 戊: 1000 });
  });
  it("筛选的分页和总数对得上、不在内存里截断：13 个有发票的订单，每页 10 条，总数 13、第二页 3 条、两页不重复", async () => {
    await 开();
    for (let i = 0; i < 13; i++) { const id = await 造项目(`批${String(i).padStart(2, "0")}`); await 发票(id, 100 + i); }
    for (const 状态 of ["yes", "partial"]) {
      const 一 = await 读(状态, 1, 10), 二 = await 读(状态, 2, 10);
      expect([一.总数, 一.行.length, 二.行.length], 状态).toEqual([13, 10, 3]);
      expect(new Set([...一.行, ...二.行].map((x) => x.id)).size).toBe(13);
    }
    const 无 = await 读("none", 1, 10);
    expect([无.总数, 无.行.length]).toEqual([0, 0]);
  });
  it("合并候选的库条件（开票条件）：已开 = 有一张有效发票或手填 > 0，没开是它的反面", async () => {
    await 开(); await 造();
    const 名 = async (where: object) => (await prisma.project.findMany({ where: { id: { in: Object.values(项目们) }, ...where } })).map((p) => p.name.replace("编造订单", "")).sort();
    expect(await 名(开票条件.已开())).toEqual(["丁", "乙", "戊", "甲"].sort());
    expect(await 名(开票条件.没开())).toEqual(["丙", "己"]);
  });
  it("内存读者（改写已开票列）：有有效发票换成合计并带币种；凭证关着同一个引用、不查库", async () => {
    await 开(); await 造();
    const 行 = await prisma.project.findMany({ where: { id: { in: Object.values(项目们) } }, select: { id: true, invoicedAmount: true, currency: true, contractCurrency: true } });
    const 后 = await 改写已开票列(行);
    const 取 = (k: string) => 后.find((r) => r.id === 项目们[k])!;
    expect([取("甲").invoicedAmount, 取("丁").invoicedAmount, 取("乙").invoicedAmount, 取("丙").invoicedAmount, 取("戊").已开币种]).toEqual([400, 1000, 1000, 0, "USD"]);
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: false });
    expect(await 改写已开票列(行)).toBe(行);
  });
  it("导入撤回拦截：手填的已开票金额拦（乙）、录过发票拦（甲）", async () => {
    await 开(); await 造();
    const 判 = async (k: string) => await prisma.$transaction(async (tx) => 项目挂件(tx as never, 项目们[k], "batch-x"));
    expect(await 判("乙")).toMatch(/已开票/);
    expect(await 判("甲")).toMatch(/发票/);
  });
  it("结算写入：有有效发票的项目，页面上的已开票金额是发票合计——对账按它比，已开票金额不能从结算里改", async () => {
    await 开();
    const id = await 造项目("甲", { invoicedAmount: 100 }); await 发票(id, 400);
    await prisma.project.update({ where: { id }, data: { settleAmount: 900, settleCurrency: "CNY", settleStatus: "已确认" } });
    const 拒 = await 以(财务, () => 改已开票金额({ ...财务 }, id, 50, { 已开票金额: 400, 结算金额: 900 }));
    expect(拒.ok).toBe(false);
    expect(await prisma.project.findUnique({ where: { id }, select: { invoicedAmount: true } })).toMatchObject({ invoicedAmount: 100 });
  });
});

describe("四、开关组合表（财务管理 × 多合同 × 去勾选 × 凭证）", () => {
  const 表: { 组合: Parameters<typeof 开关们>[0]; 去勾选: boolean; 凭证: boolean; 发票合计: boolean; 多合同: boolean; 说明: string }[] = [
    { 组合: { 多合同: true, 去勾选: true, 凭证: true }, 去勾选: false, 凭证: false, 发票合计: false, 多合同: false, 说明: "财务管理关：三个都不生效（录入口都在财务管理里）" },
    { 组合: { 财务管理: true }, 去勾选: false, 凭证: false, 发票合计: false, 多合同: false, 说明: "只开财务管理：三个新能力都关" },
    { 组合: { 财务管理: true, 多合同: true }, 去勾选: false, 凭证: false, 发票合计: false, 多合同: true, 说明: "多合同单开：合同金额取合计，已开票照旧" },
    { 组合: { 财务管理: true, 去勾选: true }, 去勾选: true, 凭证: false, 发票合计: false, 多合同: false, 说明: "去勾选单开：已开票读手填的已开票金额" },
    { 组合: { 财务管理: true, 凭证: true }, 去勾选: false, 凭证: false, 发票合计: false, 多合同: false, 说明: "凭证没带去勾选：不生效（发票合计对不上开票页的旧勾选）" },
    { 组合: { 财务管理: true, 去勾选: true, 凭证: true }, 去勾选: true, 凭证: true, 发票合计: true, 多合同: false, 说明: "去勾选 + 凭证：已开票读发票合计" },
    { 组合: { 财务管理: true, 多合同: true, 去勾选: true, 凭证: true }, 去勾选: true, 凭证: true, 发票合计: true, 多合同: true, 说明: "四个一起开（12-22 计划）：全生效" },
  ];
  for (const 行 of 表) {
    it(行.说明, async () => {
      await 开关们(行.组合);
      expect({ 去勾选: 开票按金额开着(), 凭证: 凭证开着(), 发票合计: 发票合计生效(), 多合同: 多合同开着() }).toEqual({ 去勾选: 行.去勾选, 凭证: 行.凭证, 发票合计: 行.发票合计, 多合同: 行.多合同 });
    });
  }
  it("不录金额口径（B）：开着凭证也不把发票并进已开票（发票没有数）", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
    口径.发票录金额 = false;
    expect(发票合计生效()).toBe(false);
    expect(开票条件.已开()).toEqual({ invoicedAmount: { gt: 0 } });
  });
});

describe("五、数字对拍：开票页 / 项目详情取数 / 复盘 / 数据页，同一批项目上合同、已开票、已回款一致", () => {
  it("四个开关全开；多币种、多合同、有无发票、有无汇率、结算确认与否", async () => {
    await 开关们({ 财务管理: true, 多合同: true, 去勾选: true, 凭证: true, 回款汇率: true });
    const 一 = await 造项目("一", { contractAmount: 1000 });                       // 无合同行、无发票、回款 300（已确认）
    await 回款(一, 300);
    await prisma.entProjectPayment.updateMany({ where: { projectId: 一 }, data: { confirmedAt: new Date(T0), confirmedById: 管.id } });
    const 二 = await 造项目("二", { contractAmount: 1 });                           // 两份合同 600 + 500，发票 400 + 作废 100，回款 200
    await 合同行(二, 600); await 合同行(二, 500); await 发票(二, 400); await 发票(二, 100, "CNY", { voidedAt: new Date(T0), voidedById: 财务.id, voidReason: "x" }); await 回款(二, 200);
    const 三 = await 造项目("三", { contractAmount: 1 });                           // CNY 800 + USD 200 两个币种，发票 800，回款 100 CNY + 50 USD（汇率 7）
    await 合同行(三, 800); await 合同行(三, 200, "USD"); await 发票(三, 800); await 回款(三, 100); await 回款(三, 50, "USD", 7);
    const 四 = await 造项目("四", { contractAmount: 2000, settleAmount: 1800, settleCurrency: "CNY", settleStatus: "已确认" }); // 结算已确认；手填已开票 700；老回款没汇率 USD 20（不计入）
    await prisma.project.update({ where: { id: 四 }, data: { invoicedAmount: 700 } }); await 回款(四, 20, "USD", null);
    const ids = [一, 二, 三, 四];
    // 开票页（合同金额 / 已开票）
    const 页 = await 以(财务, () => 读开票页(财务, { pageSize: 100 }));
    if (!页.ok) throw new Error("应放行");
    const 页行 = Object.fromEntries(页.行.map((x) => [x.订单号.replace("编造订单", ""), { 合同: x.合同金额, 已开票: x.开票?.已开票金额 ?? null }]));
    expect(页行).toEqual({ 一: { 合同: 1000, 已开票: null }, 二: { 合同: 1100, 已开票: 400 }, 三: { 合同: 800, 已开票: 800 }, 四: { 合同: 2000, 已开票: 700 } });
    // 项目详情取数（load.ts 用的就是这两个函数）：合同 = 改写合同列，已开票 = 改写已开票列
    const 底 = await prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, contractAmount: true, contractCurrency: true, currency: true, invoicedAmount: true } });
    const 详 = await 改写已开票列(await 改写合同列(底));
    expect(Object.fromEntries(详.map((r) => [r.name.replace("编造订单", ""), { 合同: r.contractAmount, 已开票: r.invoicedAmount }]))).toEqual(
      Object.fromEntries(Object.entries(页行).map(([k, v]) => [k, { 合同: v.合同, 已开票: v.已开票 ?? (k === "一" ? null : 0) }])),
    );
    const 合 = await 已开票合计们of(底);
    expect(ids.map((id) => 合.get(id)!.数)).toEqual([null, 400, 800, 700]);
    // 复盘：已回款 = 一 300 + 二 200 + 三（100 + 50 × 7 = 450）+ 四（CNY 无、USD 无汇率不计）= 950
    const 复 = await 以(管, () => 复盘概况of(undefined, 管, "CNY"));
    expect(复.概况.已回款).toBe(950);
    // 数据页 / 看板：按展示金额分组的合计 = 一 1000 + 二 1100 + 三 CNY 800 + 四 结算 1800（USD 200 单列一组）
    const 组 = await 按展示金额分组(prisma, { id: { in: ids } }, ["currency"] as const, true, true);
    const 按币 = Object.fromEntries(组.map((g) => [g.currency, g._sum.amount ?? 0]));
    expect(按币).toEqual({ CNY: 1000 + 1100 + 800 + 1800, USD: 200 });
  });
});
