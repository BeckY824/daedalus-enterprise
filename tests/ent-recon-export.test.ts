/**
 * 财务核对表导出（T-0575，lib/project/recon-export.ts + recon-sheet.ts）：
 *   主表一行一个订单，回款 / 发票 / 合同各一页；数和开票页、列回款、列发票、列合同逐项一致；只有系统管理员和名单里的财务能导；
 *   币种不混加、空和 0 分开、日期按北京、数字是数字格、= 开头的字不成公式；三个开关开和关各导什么；每行能认回系统、白底被改过认得出。
 * 数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不能导" } : null) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/lib/project/invoice-list";
import { 列回款 } from "@/lib/project/payment-db";
import { 列发票 } from "@/lib/project/proof-db";
import { 列合同 } from "@/lib/project/contracts-db";
import { 能导核对表, 财务管理关着话, type 核对表结果 } from "@/lib/project/recon-export";
import { 行校验of, 核对列们, 校验头, 编号头, 订单编号头 } from "@/lib/project/recon-sheet";
import { 导出核对表Action } from "@/app/(app)/invoicing/actions";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, deptId: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 导 = (u: 人) => 以(u, () => 导出核对表Action());
const 好 = (r: 核对表结果) => { if (!r.ok) throw new Error(r.error); return r; };
type 对 = Record<string, string | number | null>;
const 行们 = (t: 工作表): 对[] => t.行.map((r) => Object.fromEntries(t.表头.map((h, i) => [h, r[i] as string | number | null])));
const 页 = (r: 核对表结果, 名: string): 工作表 => 好(r).表们.find((t) => t.名 === 名)!;
const 开关们 = ["finance-mgmt", "multi-contract", "payment-fx", "invoice-by-amount", "finance-proof"];
const 拨 = async (...开: string[]) => { for (const k of 开关们) await 写能力开关(k, 开.includes(k)); };

/** 时钟固定在 北京(30, 9)；北京(日, 时) = 那个月的北京某日某时，日串 = 对应的 年-月-日 */
const 北京 = (日: number, 时 = 0) => new Date(Date.UTC(2098, 3, 日, 时 - 8));
const 日串 = (日: number) => new Date(Date.UTC(2098, 3, 日)).toISOString().slice(0, 10);
const 原开票财务 = [...开票列表财务];
let 管: 人, 销售: 人, 财务: 人, 甲: string, 乙: string, 客: string;
const 造单 = async (name: string, data: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, amount: 10, phase: "订单", node: "合同签订", ...data } as never })).id;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(北京(30, 9));
  await resetDb();
  invalidateSettingsCache();
  mocks.视图 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试只读财务", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客 = (await prisma.customer.create({ data: { name: "=编造客户", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  甲 = await 造单("编造订单甲", { contractAmount: 1000, contractCurrency: "CNY", brokerFee: 0, settleAmount: 900.5, settleCurrency: "CNY", settleStatus: "待确认", invoicedAmount: 300 });
  乙 = await 造单("编造订单乙", { result: "交付结清", node: "尾款结算" });
  await prisma.entCommission.create({ data: { projectId: 甲, basePrice: 700 } });
  await prisma.entProjectPayment.createMany({ data: [
    // 北京凌晨 1 点 = UTC 前一天：导出的日期必须是北京那一天
    { projectId: 甲, paidAt: 北京(1, 1), currency: "CNY", amount: 100.1 },
    { projectId: 甲, paidAt: 北京(2, 12), currency: "CNY", amount: 200.2, confirmedAt: 北京(3, 12), confirmedById: 财务.id },
    { projectId: 甲, paidAt: 北京(4, 12), currency: "USD", amount: 5000, fxRate: 7.1234 },
  ] });
  await prisma.entProjectContract.createMany({ data: [
    { projectId: 甲, contractNo: "=HT-1", kind: "主合同", amount: 1000, currency: "CNY", createdAt: 北京(1) },
    { projectId: 甲, contractNo: null, kind: "补充协议", amount: -200, currency: "CNY", createdAt: 北京(2) },
    { projectId: 甲, contractNo: "HT-3", kind: "补充协议", amount: 50, currency: "USD", createdAt: 北京(3) },
    { projectId: 甲, contractNo: "HT-4", kind: "主合同", amount: 9999, currency: "CNY", status: "作废", createdAt: 北京(4) },
  ] });
  await prisma.entProjectInvoice.createMany({ data: [
    { projectId: 甲, amount: 400, currency: "CNY", invoiceNo: "12345678901234567890", invoiceDate: 北京(20), createdAt: 北京(5) },
    { projectId: 甲, amount: 77, currency: "CNY", invoiceNo: "9", voidedAt: 北京(21), voidReason: "编造", createdAt: 北京(6) },
  ] });
  await 造单("编造公海单", { pooledAt: new Date() });
  await 造单("编造已删单", { deletedAt: new Date() });
  await 造单("编造丢单", { result: "丢单" });
  await 造单("编造异常单", { result: "异常状态" });
  await 造单("编造线索", { phase: "线索", node: "潜客培育", source: "仅记录用" });
  await 拨("finance-mgmt");
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => { await 拨(); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); vi.useRealTimers(); });

describe("核对表导出 · 谁能导", () => {
  it("系统管理员、名单里的财务能导；其余角色一律拒，不带任何数，也不记日志", async () => {
    for (const u of [管, 财务]) expect(页(await 导(u), "主表").行.length).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: "export", entity: "ReconSheet" } })).toBe(2);
    // director 带业务线 = 条线总管理，不是系统管理员
    for (const [角色, 线] of [["sales", null], ["sales_mgr", null], ["marketing_mgr", null], ["channel_ops", null], ["project_ops", null], ["director", "内贸"], ["admin", null], ["coach", null]] as const) {
      const u = await 造人(`x-${角色}`, "测试其他", "SALES", 角色, 线);
      忘掉企业版范围();
      const r = await 导(u);
      expect(r.ok, 角色).toBe(false);
      expect(Object.keys(r).sort(), 角色).toEqual(["error", "ok"]);
      expect(await 以(u, () => 能导核对表(u)), 角色).toBe(false);
    }
    expect(await prisma.auditLog.count({ where: { action: "export", entity: "ReconSheet" } })).toBe(2);
  });

  it("切换视图里不给导；「财务管理」关着不给导、按钮也不摆", async () => {
    mocks.视图 = true;
    expect((await 导(管)).ok).toBe(false);
    mocks.视图 = false;
    await 拨();
    expect(await 导(管)).toEqual({ ok: false, error: 财务管理关着话 });
    expect(await 以(管, () => 能导核对表(管))).toBe(false);
  });

  it("财务没进「可标已开票」名单（不能填结算）：能导，但没有结算底价三列；校验照样对得上", async () => {
    await setSetting(可标已开票键, []);
    invalidateSettingsCache(); 忘掉企业版范围();
    const t = 页(await 导(财务), "主表");
    expect(t.表头.filter((h) => h.includes("底价"))).toEqual([]);
    for (const r of 行们(t)) expect(行校验of("主表", r)).toBe(r[校验头]);
  });
});

describe("核对表导出 · 数", () => {
  it("新开关都关：主表取项目上那一格；空和 0 分开；美元回款不加进人民币；回款明细照导，发票、合同两页只有表头并写明原因", async () => {
    const r = await 导(财务);
    const 主 = 行们(页(r, "主表"));
    const a = 主.find((x) => x[编号头] === 甲)!, b = 主.find((x) => x[编号头] === 乙)!;
    expect(a).toMatchObject({ 客户: "=编造客户", "项目 / 订单": "编造订单甲", 合同金额: 1000, 合同币种: "CNY", 居间费: 0, 结算金额: 900.5, 结算币种: "CNY", 结算底价: 700, 结算底价币种: "CNY", 结算确认状态: "待确认", 回款合计: 300.3, 回款币种: "CNY", 已开票金额: 300, 已开票币种: "CNY" });
    expect(a["其他币种回款合计"]).toMatch(/^USD .*5,000$/);
    for (const k of ["合同金额", "合同币种", "居间费", "可开票金额", "结算金额", "结算底价", "回款合计", "已开票金额"]) expect(b[k], k).toBeNull();
    const 回 = 行们(页(r, "回款明细"));
    expect(回.map((x) => [x.回款日期, x.回款金额, x.回款币种, x.汇率, x.财务确认])).toEqual([[日串(1), 100.1, "CNY", null, null], [日串(2), 200.2, "CNY", null, null], [日串(4), 5000, "USD", null, null]]);
    expect(回.every((x) => x[订单编号头] === 甲)).toBe(true);
    for (const n of ["发票明细", "合同明细"]) { expect(页(r, n).行).toEqual([]); expect(页(r, n).表头.length).toBeGreaterThan(5); }
    const 说 = JSON.stringify(页(r, "说明").行);
    expect(好(r).文件名).toBe(`财务核对表-${日串(30).replace(/-/g, "")}-0900.xlsx`);
    expect(说).toContain(`北京时间 ${日串(30)} 09:00`);
    for (const w of ["合同明细", "发票明细", "汇率"]) expect(说).toContain(`["${w}"`);
  });

  it("新开关都开：合同合计 800 + 另有美元、已开票取有效发票 400，明细带作废行、汇率、确认；和开票页 / 列回款 / 列发票 / 列合同逐项一致", async () => {
    await 拨(...开关们);
    const r = await 导(财务);
    const 主 = 行们(页(r, "主表"));
    const a = 主.find((x) => x[编号头] === 甲)!;
    expect(a).toMatchObject({ 合同金额: 800, 合同币种: "CNY", 已开票金额: 400, 已开票币种: "CNY" });
    expect(a["其他币种合同金额"]).toMatch(/^USD .*50$/);
    const 面 = await 以(财务, () => 读开票页(财务, { pageSize: 100 }));
    if (!面.ok) throw new Error("应该放行");
    expect(主.map((x) => [x[编号头], x.客户, x["项目 / 订单"], x.合同金额, x.可开票金额, x.已开票金额])).toEqual(面.行.map((x) => [x.id, x.客户, x.订单号, x.合同金额, x.可开票金额, x.开票!.已开票金额]));
    const [款, 票, 合] = await 以(管, () => Promise.all([列回款(甲), 列发票(管, 甲), 列合同(管, 甲)]));
    if (!票.ok || !合.ok) throw new Error("应该放行");
    expect(行们(页(r, "回款明细")).map((x) => [x[编号头], x.回款金额, x.回款币种, x.汇率, x.财务确认])).toEqual(款.map((x) => [x.id, x.amount, x.currency, x.fxRate, x.confirmedAt ? "已确认" : "未确认"]));
    expect(行们(页(r, "发票明细")).map((x) => [x[编号头], x.发票号码, x.开票日期, x.发票金额, x.状态])).toEqual([[票.发票们[0].id, "12345678901234567890", 日串(20), 400, "有效"], [票.发票们[1].id, "9", null, 77, "作废"]]);
    expect(行们(页(r, "合同明细")).map((x) => [x[编号头], x.合同号, x.合同类型, x.合同金额, x.合同币种, x.状态])).toEqual(合.合同们.map((x) => [x.id, x.contractNo, x.kind, x.amount, x.currency, x.status]));
    expect(合.合同们.length).toBe(4);
  });

  it("表头不随开关变；「改成」列全空；每行重算校验一致，白底任一格被改就对不上", async () => {
    const 头 = async () => 好(await 导(管)).表们.slice(0, 4).map((t) => t.表头);
    const 关 = await 头();
    await 拨(...开关们);
    const r = await 导(管);
    expect(await 头()).toEqual(关);
    (["主表", "回款", "发票", "合同"] as const).forEach((k, i) => {
      const t = 好(r).表们[i];
      expect(new Set(t.表头).size, `${k}表头不重名`).toBe(t.表头.length);
      expect(t.行.length).toBeGreaterThan(0);
      for (const x of 行们(t)) {
        for (const c of 核对列们[k]) if (c.填写) expect(x[c.头]).toBeNull();
        expect(行校验of(k, x)).toBe(x[校验头]);
        for (const c of 核对列们[k]) {
          if (c.头 === 校验头) continue;
          const 改后 = 行校验of(k, { ...x, [c.头]: c.型 === "文字" ? "改过" : 123.45 });
          if (c.填写) expect(改后, c.头).toBe(x[校验头]); else expect(改后, c.头).not.toBe(x[校验头]);
        }
      }
    });
  });

  it("恰好 500、501 单和 1203 单跨批：一单不少、不重，顺序和开票页一样", async () => {
    const 造到 = async (n: number) => {
      const 有 = await prisma.project.count({ where: { name: { startsWith: "编造批量" } } });
      await prisma.project.createMany({ data: Array.from({ length: n - 2 - 有 }, (_, i) => ({ name: `编造批量${有 + i}`, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, amount: 1, phase: "订单", node: "合同签订", contractAmount: 有 + i, createdAt: new Date(Date.UTC(2090, 0, 1) + (有 + i) * 60_000) })) });
    };
    for (const n of [500, 501, 1203]) {
      await 造到(n);
      const r = 好(await 导(财务));
      const 号 = 行们(r.表们[0]).map((x) => x[编号头]);
      expect([r.订单数, 号.length, new Set(号).size]).toEqual([n, n, n]);
      const 面 = await 以(财务, () => 读开票页(财务, { pageSize: 100, page: 5 }));
      expect(号.slice(400, 500)).toEqual(面.ok && 面.行.map((x) => x.id));
    }
  }, 120_000);
});

describe("核对表导出 · 写成 xlsx", () => {
  it("金额是数字格、空格不写成 0、= 开头的字仍是文本且带防公式标记、文字类填写格是文本格式", async () => {
    await 拨(...开关们);
    const r = 好(await 导(管));
    const f = unzipSync(写xlsx(r.表们));
    const 主 = strFromU8(f["xl/worksheets/sheet1.xml"]), 票 = strFromU8(f["xl/worksheets/sheet3.xml"]);
    expect(主).toContain('s="3"><v>800</v></c>');
    expect(主).toContain('s="3"><v>0</v></c>');
    expect(主).toMatch(/t="inlineStr" s="2"><is><t xml:space="preserve">=编造客户</);
    expect(Object.values(f).some((x) => strFromU8(x).includes("<f>"))).toBe(false);
    expect(票).toMatch(/s="2"><is><t xml:space="preserve">12345678901234567890<\/t><\/is><\/c><c r="D2" s="5"\/>/);
    const 样 = strFromU8(f["xl/styles.xml"]);
    expect(样).toContain('quotePrefix="1"');
    expect(样.match(/<cellXfs[\s\S]*<\/cellXfs>/)![0].match(/<xf /g)!.length).toBe(7);
  });

  it("没给列式的表（别的导出）和原来一样：全部文本格，数字也按文本写", () => {
    const x = strFromU8(unzipSync(写xlsx([{ 名: "甲", 表头: ["a"], 行: [[12], [null]] }]))["xl/worksheets/sheet1.xml"]);
    expect(x).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">a</t></is></c>');
    expect(x).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">12</t></is></c>');
    expect(x).toContain('<row r="3"></row>');
  });
});
