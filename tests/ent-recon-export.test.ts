/**
 * 财务核对表导出（T-0575，packs/finance/lib/recon-export.ts + recon-sheet.ts）：
 *   主表一行一个订单，回款 / 发票 / 合同各一页；数和开票页、列回款、列发票、列合同逐项一致；只有系统管理员和名单里的财务能导；
 *   币种不混加、空和 0 分开、日期按北京、数字是数字格、= 开头的字不成公式；三个开关开和关各导什么；每行能认回系统、白底被改过认得出。
 * 数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不能导" } : null) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 列回款 } from "@/packs/finance/lib/payment-db";
import { 列发票 } from "@/packs/finance/lib/proof-db";
import { 列合同 } from "@/lib/project/contracts-db";
import { 能导核对表, 财务管理关着话, type 核对表结果 } from "@/packs/finance/lib/recon-export";
import { 成表, 行校验of, 底价头们, 核对列们, 校验头, 编号头, 订单编号头 } from "@/packs/finance/lib/recon-sheet";
import { 导出核对表Action } from "@/packs/finance/ui/invoicing/actions";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";
import { 读xlsx各表 } from "@/lib/import/xlsx";
import { 每人选口径键, 隐底价键 } from "@/lib/project/settle-pick-switch";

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
const 月初前 = 46_841 * 86_400_000; // 某个 30 天的月份 1 号的前一天（UTC 零点），从纪元起算，不写日历日期
const 北京 = (日: number, 时 = 0) => new Date(月初前 + 日 * 86_400_000 + (时 - 8) * 3_600_000);
const 日串 = (日: number) => 北京日(北京(日));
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
afterEach(async () => { await 拨(); for (const k of [每人选口径键, 隐底价键]) await 写能力开关(k, false); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); vi.useRealTimers(); });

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

describe("核对表导出 · 隐藏结算底价", () => {
  const 底价列 = (r: 核对表结果) => 页(r, "主表").表头.filter((h) => h.includes("底价"));
  const 说明有底价 = (r: 核对表结果) => JSON.stringify(页(r, "说明").行).includes("你没有填结算的权限");

  it("不藏财务和系统管理员（T-0696，E-1486 / E-1513）：两个开关都开，系统管理员和财务导出来照样有底价三列、数对得上，和只开一个时一样", async () => {
    await 写能力开关(每人选口径键, true);
    const 前 = new Map<string, 对[]>();
    for (const u of [管, 财务]) { const r = await 导(u); expect(底价列(r), u.name).toEqual(底价头们); 前.set(u.id, 行们(页(r, "主表"))); }
    await 写能力开关(隐底价键, true);
    for (const u of [管, 财务]) {
      const r = await 导(u);
      expect(底价列(r), u.name).toEqual(底价头们);
      expect(行们(页(r, "主表")), u.name).toEqual(前.get(u.id));
      expect(行们(页(r, "主表")).find((x) => x[编号头] === 甲), u.name).toMatchObject({ 结算底价: 700, 结算底价币种: "CNY" });
    }
    const 记们 = await prisma.auditLog.findMany({ where: { action: "export", entity: "ReconSheet" }, select: { detail: true } });
    expect(记们.length).toBe(4);
    for (const x of 记们) expect(JSON.parse(x.detail!)).toMatchObject({ 含底价: true });
  });

  it("都开：能进开票页但没有填结算权限的销售，表头、说明页、行校验、日志都不带底价；没权限的财务也没有三列，说明页也一个字不提（不是财务就在藏的范围里）", async () => {
    const 销 = await 造人("s9", "测试开票销售", "SALES", "sales");
    开票列表财务.add(销.id); // 进开票页的名单里有他，「可标已开票」里没有 = 不能填结算
    await 写能力开关(每人选口径键, true);
    await 写能力开关(隐底价键, true);
    忘掉企业版范围();
    const r = await 导(销);
    expect(JSON.stringify(好(r).表们)).not.toContain("底价");
    const a = 行们(页(r, "主表")).find((x) => x[编号头] === 甲)!;
    expect(Object.values(a)).not.toContain(700);
    // 行校验只由看得见的格算出来：库里的底价改了，校验一字不变（带了底价就会变，也就能拿来猜底价）
    expect(行校验of("主表", a)).toBe(a[校验头]);
    await prisma.entCommission.updateMany({ where: { projectId: 甲 }, data: { basePrice: 701 } });
    expect(行们(页(await 导(销), "主表")).find((x) => x[编号头] === 甲)![校验头]).toBe(a[校验头]);
    for (const x of await prisma.auditLog.findMany({ where: { action: "export", entity: "ReconSheet" }, select: { summary: true, detail: true } })) expect(JSON.stringify(x)).not.toMatch(/70[01]/);
    await setSetting(可标已开票键, []);
    invalidateSettingsCache(); 忘掉企业版范围();
    const f = await 导(财务);
    expect(底价列(f)).toEqual([]);
    expect(说明有底价(f)).toBe(false);
    expect(JSON.stringify(好(f).表们)).not.toContain("底价");
    await 写能力开关(隐底价键, undefined);
    expect(说明有底价(await 导(财务)), "隐藏结算底价关着：照旧写明没列出的原因").toBe(true);
  });
});

/** 模拟别的软件打开再另存：改掉某一页的 xml，再用导入那套读表器读回来，按表头成键值 */
const 另存读回 = (t: 工作表, 改: (xml: string) => string = (x) => x): Record<string, string>[] => {
  const f = unzipSync(写xlsx([t]));
  const 前 = strFromU8(f["xl/worksheets/sheet1.xml"]), 后 = 改(前);
  f["xl/worksheets/sheet1.xml"] = strToU8(后);
  const [头, ...行] = 读xlsx各表(zipSync(f))[0].rows;
  return 行.map((r) => Object.fromEntries(头.map((h, i) => [h, r[i] ?? ""])));
};
const 换 = (a: string, b: string) => (x: string) => { if (!x.includes(a)) throw new Error(`表里没有 ${a}`); return x.replace(a, b); };

describe("核对表导出 · 行校验：另存不算改，真改认得出", () => {
  const 款 = (改: Record<string, string | number | null> = {}) => 成表("回款", [{ 客户: "编造客户", "项目 / 订单": "编造单", 回款日期: 日串(1), 回款金额: 300.3, 回款币种: "CNY", 汇率: null, 财务确认: "未确认", [编号头]: "p1", [订单编号头]: "o1", ...改 }]);
  const 一致 = (t: 工作表, 改?: (xml: string) => string) => { const [x] = 另存读回(t, 改); return 行校验of("回款", x) === x[校验头]; };
  const 序列 = (日: number) => String(Date.parse(`${日串(日)}T00:00:00Z`) / 86_400_000 + 25_569);
  const 文本格 = (v: string) => `<is><t xml:space="preserve">${v}</t></is>`;

  it("原样读回一致", () => expect(一致(款())).toBe(true));

  it.each([
    ["300.30000000000001", 300.3], ["300.29999999999995", 300.3], ["300.30", 300.3], ["3.003E2", 300.3], ["0.0", 0], ["-0", 0], ["1234567.8900000001", 1234567.89],
  ])("金额另存成 %s：不算改", (后, 前) => expect(一致(款({ 回款金额: 前 }), 换(`<v>${前}</v>`, `<v>${后}</v>`))).toBe(true));

  it.each([["300.3"], ["300.30 "], ["３００．３"]])("金额格被存成文本「%s」：不算改；带千分位也认得", (字) => {
    expect(一致(款(), (x) => x.replace(/<c r="(\w+)" s="3"><v>300\.3<\/v><\/c>/, (_, 位) => `<c r="${位}" t="inlineStr">${文本格(字)}</c>`))).toBe(true);
    const x: Record<string, string> = { ...另存读回(款({ 回款金额: 1234567.8 }))[0], 回款金额: "1,234,567.80" };
    expect(行校验of("回款", x)).toBe(x[校验头]);
  });

  it("汇率的长小数另存成 15 位有效数字：不算改；改最后一位小数认得出", () => {
    expect(一致(款({ 汇率: 1 / 7 }), 换(`<v>${1 / 7}</v>`, "<v>0.142857142857143</v>"))).toBe(true);
    expect(一致(款({ 汇率: 7.1234 }), 换("<v>7.1234</v>", "<v>7.1235</v>"))).toBe(false);
  });

  it("控制字符写表时去掉、换行 \\r\\n / \\r / \\n 互换、首尾空格、超长截断、组合字符：不算改", () => {
    for (const 名 of ["编造\u0007客\u001F户", "编造\r\n客户", "编造\r客户", "编造\n客户", " 编造客户 ", "\u3000编造客户\u00A0", "编造_x000D_\n客户", "长".repeat(40_000), "Cafe\u0301", "=编造", "0012", "TRUE", "12345678901234567890", "坏\uD83D字"]) {
      const t = 款({ 客户: 名 });
      expect(一致(t), JSON.stringify(名.slice(0, 20))).toBe(true);
      expect(一致(t, (x) => x.replace(/\r\n?/g, "\n")), JSON.stringify(名.slice(0, 20))).toBe(true);
      expect(一致(t, (x) => x.replace(/\r\n?|\n/g, "\r\n")), JSON.stringify(名.slice(0, 20))).toBe(true);
      if (!名.includes("_x000D_")) expect(一致(t, (x) => x.replace(/\r\n?|\n/g, "_x000D_\n")), JSON.stringify(名.slice(0, 20))).toBe(true);
    }
    expect(一致(款({ 客户: " 编造客户 " }), 换("> 编造客户 <", ">编造客户<"))).toBe(true);
  });

  it("日期另存成 Excel 日期、斜杠、年月日、带时刻、不补零：同一天不算改；差一天认得出", () => {
    const [年, 月] = 日串(1).split("-");
    for (const 后 of [序列(1), `${序列(1)}.0`, `${年}/${月}/01`, `${年}/${Number(月)}/1`, `${年}年${Number(月)}月1日`, `${日串(1)} 00:00:00`, `${年}.${月}.01`, `${年}${月}01`]) expect(一致(款(), 换(文本格(日串(1)), 文本格(后))), 后).toBe(true);
    for (const 后 of [序列(2), 日串(2), "", "不是日期"]) expect(一致(款(), 换(文本格(日串(1)), 文本格(后))), 后).toBe(false);
  });

  it("空的几种写法不算改；空和 0 不是一回事", () => {
    for (const 空 of [null, "", " ", undefined]) expect(行校验of("回款", { ...另存读回(款())[0], 汇率: 空 === undefined ? "" : 空 })).toBe(另存读回(款())[0][校验头]);
    expect(行校验of("回款", { ...另存读回(款())[0], 汇率: 0 })).not.toBe(另存读回(款())[0][校验头]);
    const 零 = 另存读回(款({ 回款金额: 0 }))[0];
    expect(行校验of("回款", { ...零, 回款金额: "" })).not.toBe(零[校验头]);
  });

  it("真改了认得出：一分钱、一个字、开头的 0、文字列的全角半角、数字格写成字", () => {
    for (const 后 of ["300.31", "300.29", "300.301", "-300.3", "3003"]) expect(一致(款(), 换("<v>300.3</v>", `<v>${后}</v>`)), 后).toBe(false);
    expect(一致(款({ 回款金额: 999999999999.99 }), 换("<v>999999999999.99</v>", "<v>999999999999.98</v>"))).toBe(false);
    for (const [前, 后] of [["编造客户", "编造客尸"], ["编造(甲)", "编造（甲）"], ["0012", "12"], ["编造\n客户", "编造客户"], ["a b", "ab"]]) expect(一致(款({ 客户: 前 }), 换(文本格(前), 文本格(后))), 后).toBe(false);
    for (const 字 of ["三百", "300.3元", "0x12", "3,003", "30,0.3"]) { const x: Record<string, string> = { ...另存读回(款())[0], 回款金额: 字 }; expect(行校验of("回款", x), 字).not.toBe(x[校验头]); }
  });

  it("导出的四页整本读回来，每一行都对得上", async () => {
    await 拨(...开关们);
    await prisma.project.update({ where: { id: 甲 }, data: { name: "编造\u0007订单\r\n甲 " } });
    const 表 = 读xlsx各表(写xlsx(好(await 导(管)).表们));
    (["主表", "回款", "发票", "合同"] as const).forEach((k, i) => {
      const [头, ...行] = 表[i].rows;
      expect(行.length, k).toBeGreaterThan(0);
      for (const r of 行) { const x = Object.fromEntries(头.map((h, j) => [h, r[j] ?? ""])); expect(行校验of(k, x), k).toBe(x[校验头]); }
    });
  });
});

describe("核对表导出 · 数", () => {
  it("合同金额空、但居间费或手改的可开票金额有数：合同币种照写项目币种；三样都空也照写（导回时靠它比有没有改过）", async () => {
    const 丙 = await 造单("编造订单丙", { currency: "USD", brokerFee: 20 });
    const 丁 = await 造单("编造订单丁", { currency: "USD", invoiceAmountOverride: 30 });
    const 戊 = await 造单("编造订单戊", { currency: "USD" });
    const 主 = 行们(页(await 导(管), "主表"));
    const 取 = (id: string) => { const x = 主.find((y) => y[编号头] === id)!; return [x.合同金额, x.居间费, x.可开票金额, x.合同币种]; };
    expect(取(丙)).toEqual([null, 20, null, "USD"]);
    expect(取(丁)).toEqual([null, null, 30, "USD"]);
    expect(取(戊)).toEqual([null, null, null, "USD"]);
  });

  it("合同、发票全部作废：合计写 0，说明页写明这个 0 是作废光了；开关关着不写这句", async () => {
    const 说 = (r: 核对表结果) => 页(r, "说明").行.filter((x) => x[0] === "全部作废").map((x) => x[1]).join();
    expect(说(await 导(管))).toBe("");
    await 拨(...开关们);
    await prisma.entProjectContract.updateMany({ data: { status: "作废" } });
    await prisma.entProjectInvoice.updateMany({ data: { voidedAt: 北京(21) } });
    const r = await 导(管);
    expect(行们(页(r, "主表")).find((x) => x[编号头] === 甲)).toMatchObject({ 合同金额: 0, 已开票金额: 0 });
    expect(说(r)).toMatch(/合同.*合同金额写 0.*发票.*已开票金额写 0/);
  });

  it("新开关都关：主表取项目上那一格；空和 0 分开；美元回款不加进人民币；回款明细照导，发票、合同两页只有表头并写明原因", async () => {
    const r = await 导(财务);
    const 主 = 行们(页(r, "主表"));
    const a = 主.find((x) => x[编号头] === 甲)!, b = 主.find((x) => x[编号头] === 乙)!;
    expect(a).toMatchObject({ 客户: "=编造客户", "项目 / 订单": "编造订单甲", 合同金额: 1000, 合同币种: "CNY", 居间费: 0, 结算金额: 900.5, 结算币种: "CNY", 结算底价: 700, 结算底价币种: "CNY", 结算确认状态: "待确认", 回款合计: 300.3, 回款币种: "CNY", 已开票金额: 300, 已开票币种: "CNY" });
    expect(a["其他币种回款合计"]).toMatch(/^USD .*5,000$/);
    expect(b.合同币种).toBe("CNY");
    for (const k of ["合同金额", "居间费", "可开票金额", "结算金额", "结算底价", "回款合计", "已开票金额"]) expect(b[k], k).toBeNull();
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
      await prisma.project.createMany({ data: Array.from({ length: n - 2 - 有 }, (_, i) => ({ name: `编造批量${有 + i}`, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, amount: 1, phase: "订单", node: "合同签订", contractAmount: 有 + i, createdAt: new Date(北京(1).getTime() - 3000 * 86_400_000 + (有 + i) * 60_000) })) });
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
