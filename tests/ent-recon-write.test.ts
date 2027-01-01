/**
 * 核对表导入 · 写入、快照、撤回、批次锁（T-0576 第二段，packs/finance/lib/recon-steps.ts + recon-batch.ts），和两个补的写函数。数据都是编的，汇率从 deps 注入、不连网。
 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { AsyncResource } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ 坏: null as null | (() => Promise<void>) }));
vi.mock("@/packs/finance/lib/payment-db", async (原) => {
  const m = await 原<typeof import("@/packs/finance/lib/payment-db")>();
  return { ...m, 核对改回款: async (...a: Parameters<typeof m.核对改回款>) => { await mocks.坏?.(); return m.核对改回款(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 库忙错误 } from "@/lib/check-then-write";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { invalidateSettingsCache } from "@/lib/settings";
import type { FxDeps } from "@/lib/fx";
import { 写xlsx } from "@/lib/xlsx-write";
import { 写一批 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 比对核对表, 格键, 计划摘要, 读核对表, 外币缺汇率话, 没取到汇率不固定话, 首批不确认话, type 核对计划 } from "@/packs/finance/lib/recon-import";
import { 开核对批次, 写核对批次, 撤核对批次, 断了毫秒, type 开批选项 } from "@/packs/finance/lib/recon-batch";
import { 页面改过话 } from "@/packs/finance/lib/recon-steps";
import { 改合同 } from "@/lib/pack-write/contract";
import { 核对写 } from "@/lib/project-core/recon-scope";
import { 回款汇率写 } from "@/lib/team-scope";
import { 备注头 } from "@/packs/finance/lib/recon-sheet";
import { 填结算, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 没固定原因 } from "@/lib/project-core/settle-words";
import { 确认回款, 建发票, 改发票, 发票已开票合计 } from "@/packs/finance/lib/proof-db";
import { 写能力开关 } from "@/lib/capability-store";
import { 核对改回款 } from "@/packs/finance/lib/payment-db";
import { 减款混币话 } from "@/lib/project-core/contracts";
import { 造核对数据, 造人, 造单, 拨, 填表, 开关们, 北京, type 人, type 填 } from "./helpers/recon-seed";

const 原开票财务 = [...开票列表财务];
let 管: 人, 财务: 人, 销售: 人;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(北京(30, 9));
  await resetDb();
  invalidateSettingsCache();
  mocks.坏 = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  ({ 管, 财务, 销售 } = await 造核对数据());
  开票列表财务.add(财务.id);
  忘掉企业版范围();
});
afterEach(async () => { await 拨(); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); vi.useRealTimers(); });

const 过 = (毫秒: number) => vi.setSystemTime(Date.now() + 毫秒);
/** 汇率接口（注入，不连网）：那几天每天都是这个数 / 一律取不到 */
const 汇 = (率: number | null): Partial<FxDeps> => ({
  attempts: 1, cache: { get: async () => null, set: async () => {} } as never,
  fetchImpl: vi.fn(async (u: string | URL | Request) => {
    const q = new URL(String(u)).searchParams;
    return 率 === null ? new Response("", { status: 500 }) : new Response(JSON.stringify({ head: { rep_code: "200" }, data: { searchlist: [q.get("currency")] }, records: [{ date: q.get("endDate"), values: [String(率)] }] }), { status: 200 });
  }) as never,
});
const 无网 = 汇(null);
const 表of = async (改: 填) => {
  const r = await 以谁的身份(管.id, () => 导出核对表(管, new Date()));
  if (!r.ok) throw new Error(r.error);
  const 表 = 读核对表(填表(写xlsx(r.表们), 改));
  if (!表.ok) throw new Error(表.error);
  return 表;
};
type 表 = Awaited<ReturnType<typeof 表of>>;
const 比 = async (表: 表, u = 财务, 带确认 = false): Promise<核对计划> => { const r = await 以谁的身份(u.id, () => 比对核对表(u, 表, new Date(), { 带确认 })); if (!r.ok) throw new Error(r.error); return r; };
const 开 = (表: 表, 选: Partial<开批选项> = {}, u = 财务) => 以谁的身份(u.id, () => 开核对批次(u, 表, { 依据: "E-1425", 取汇率: 无网, ...选 }));
const 接着写 = (id: string, u = 财务, 段长毫秒?: number, 取汇率 = 无网) => 以谁的身份(u.id, () => 写核对批次(u, id, { 取汇率, 段长毫秒 }));
const 好 = <T extends { ok: boolean }>(r: T) => { if (!r.ok) throw new Error((r as unknown as { error: string }).error); return r as Extract<T, { ok: true }>; };
/** 一口气写完 */
const 写 = async (改: 填, 选: Partial<开批选项> = {}, u = 财务) => { const o = 好(await 开(await 表of(改), 选, u)); return 好(await 接着写(o.批次Id!, u, undefined, 选.取汇率)); };
const 撤 = (id: string, u = 管, 段长毫秒?: number) => 以谁的身份(u.id, () => 撤核对批次(u, id, "导错了", { 段长毫秒 }));
/** 业务表整行；updatedAt 是系统自己的时刻，不算 */
const 业务 = async () => {
  const 去 = (们: object[]) => 们.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== "updatedAt")));
  const 序 = { orderBy: { id: "asc" as const } };
  return JSON.stringify([去(await prisma.project.findMany(序)), 去(await prisma.entCommission.findMany({ orderBy: { projectId: "asc" } })), 去(await prisma.entProjectPayment.findMany(序)), 去(await prisma.entProjectInvoice.findMany(序)), 去(await prisma.entProjectContract.findMany(序))]);
};
const 单 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 款 = (id: string) => prisma.entProjectPayment.findUniqueOrThrow({ where: { id } });
const 提成 = (id: string) => prisma.entCommission.findUniqueOrThrow({ where: { projectId: id } });
const 各改一格: 填 = {
  主表: { "o-jia": { 结算金额: 905, 结算底价: 710 }, "o-bing": { 居间费: 25, 可开票金额: 460 } }, 合同: { "k-1": { 合同金额: 1100, 合同号: "HT-9" }, "k-2": { 状态: "作废", [`!${备注头}`]: "签重了" } },
  回款: { "p-1": { 回款金额: 110.1, 财务确认: "已确认（凭证后补）" }, "p-3": { 汇率: 7.2 } }, 发票: { "i-1": { 发票金额: 410 } },
};

describe("写入", () => {
  it("财务（只读管理员）整批写：每格等于新值，再比一次 0 处要写；操作日志逐步加整批一条；提醒表不变", async () => {
    const 提醒 = await prisma.entNotice.count();
    const 表 = await 表of(各改一格);
    const o = 好(await 开(表));
    const r = 好(await 接着写(o.批次Id!));
    expect([r.完了, r.没写, r.写成步, r.总步]).toEqual([true, [], 9, 9]);
    expect(await 单("o-jia")).toMatchObject({ settleAmount: 905, settleCurrency: "CNY", settleStatus: "待确认", settleById: 财务.id });
    expect(await 提成("o-jia")).toMatchObject({ basePrice: 710, updatedById: 财务.id, fixedAt: null });
    expect(await 单("o-bing")).toMatchObject({ brokerFee: 25, invoiceAmountOverride: 460, contractAmount: 500 });
    expect(await prisma.entProjectContract.findUnique({ where: { id: "k-1" } })).toMatchObject({ amount: 1100, contractNo: "HT-9", kind: "主合同" });
    expect(await prisma.entProjectContract.findUnique({ where: { id: "k-2" } })).toMatchObject({ status: "作废", voidedById: 财务.id });
    expect(await 款("p-1")).toMatchObject({ amount: 110.1, confirmedById: 财务.id, noProofKind: "later" });
    expect(await 款("p-3")).toMatchObject({ fxRate: 7.2, fxManual: true });
    expect(await prisma.entProjectInvoice.findUnique({ where: { id: "i-1" } })).toMatchObject({ amount: 410, invoiceNo: "12345678901234567890" });
    const 再 = await 比(表);
    expect(再.计数.要写).toBe(0);
    expect(好(await 开(表)).批次Id).toBeNull();
    const 日志 = await prisma.auditLog.groupBy({ by: ["action"], where: { action: { not: "export" } }, _count: true });
    expect(Object.fromEntries(日志.map((x) => [x.action, x._count]))).toMatchObject({ "recon-import": 1, "recon-money": 1, "recon-payment": 1, "contract-update": 1, "contract-void": 1, "invoice-update": 1, "payment-confirm": 1, "payment-fx-manual": 1, "settle-fill": 1, "invoice-amount": 1 });
    expect(await prisma.entNotice.count()).toBe(提醒);
  });

  it("批次表和整批那条日志里没有名字、备注；摘要里没有底价", async () => {
    await 写({ ...各改一格, 发票: { "i-1": { 发票金额: 410, [`!${备注头}`]: "编造备注张三" } } });
    const 落 = JSON.stringify([await prisma.entImportBatch.findMany(), await prisma.entImportRow.findMany(), await prisma.auditLog.findMany({ where: { entity: "ReconSheet" }, select: { summary: true, detail: true } })]);
    for (const w of ["编造", "张三"]) expect(落, w).not.toContain(w);
    expect(JSON.stringify(await prisma.auditLog.findMany({ select: { summary: true } }))).not.toContain("710");
  });

  it("预演之后系统里改过：带指纹的整批不写；只写看过的那些，别的列出", async () => {
    const 表 = await 表of({ 主表: { "o-bing": { 居间费: 25 } }, 回款: { "p-1": { 回款金额: 130 } } });
    const 预 = await 比(表);
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 120 } });
    const 前 = await 业务();
    expect(await 开(表, { 指纹: 预.指纹 })).toMatchObject({ ok: false, error: expect.stringMatching(/重新预演/) });
    expect([await 业务(), await prisma.entImportBatch.count()]).toEqual([前, 0]);
    const 看过 = 预.格们.filter((g) => g.结果 === "要写" && g.字段 !== "居间费").map(格键);
    const o = 好(await 开(表, { 看过 }));
    expect([o.批次Id, o.计划.格们.map((g) => g.结果)]).toEqual([null, ["以系统为准", "以系统为准"]]);
  });

  it("只写看过的：退掉一格，同一行的币种、金额和靠它的确认一起退，别的单照写", async () => {
    const 表 = await 表of({ 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" }, "o-bing": { 居间费: 25 } }, 回款: { "p-1": { 回款金额: 130, 回款币种: "USD", 财务确认: "已确认（现金，没有凭证）" } } });
    const 系统 = async (结: number, 款额: number) => { await prisma.project.update({ where: { id: "o-jia" }, data: { settleAmount: 结 } }); await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 款额 } }); };
    await 系统(905, 130); // 预览时系统里正好已是表里填的
    const 预 = await 比(表, 财务, true);
    expect(Object.fromEntries(预.格们.map((g) => [g.字段, g.结果]))).toEqual({ 结算金额: "已是", 结算确认状态: "要写", 居间费: "要写", 回款金额: "已是", 回款币种: "要写", 财务确认: "要写" });
    await 系统(900.5, 100.1); // 写之前又有人改回去
    const o = 好(await 开(表, { 带确认: true, 看过: 预.格们.filter((g) => g.结果 === "要写").map(格键) }));
    expect(Object.fromEntries(o.计划.格们.map((g) => [g.字段, g.结果]))).toEqual({ 结算金额: "以系统为准", 结算确认状态: "以系统为准", 居间费: "要写", 回款金额: "以系统为准", 回款币种: "以系统为准", 财务确认: "以系统为准" });
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 写成步: 1, 固定了: 0, 预演会固定: 0 });
    expect([await 单("o-jia"), await 提成("o-jia"), await 款("p-1")]).toMatchObject([{ settleAmount: 900.5, settleStatus: "待确认" }, { fixedAt: null }, { amount: 100.1, currency: "CNY", confirmedAt: null }]);
  });

  it("只写看过的：合同币种那格退了，头一次填的已开票金额、底价跟着退", async () => {
    const 表 = await 表of({ 主表: { "o-ding": { 合同币种: "USD", 已开票金额: 50 }, "o-bing": { 合同币种: "USD", 结算底价: 50 } } });
    const 改币 = (币: string) => prisma.project.updateMany({ where: { id: { in: ["o-ding", "o-bing"] } }, data: { contractCurrency: 币 } });
    await 改币("USD"); // 预览时系统里正好已是表里填的
    const 预 = await 比(表);
    const 果 = (r: 核对计划) => Object.fromEntries(r.格们.map((g) => [`${g.行编号}.${g.字段}`, g.结果]));
    expect(果(预)).toEqual({ "o-ding.合同币种": "已是", "o-ding.已开票金额": "要写", "o-bing.合同币种": "已是", "o-bing.结算底价": "要写" });
    await 改币("CNY"); // 写之前又有人改回去
    const 前 = await 业务();
    const o = 好(await 开(表, { 看过: 预.格们.filter((g) => g.结果 === "要写").map(格键) }));
    expect([o.批次Id, new Set(Object.values(果(o.计划)))]).toEqual([null, new Set(["以系统为准"])]);
    expect(await 业务()).toBe(前);
  });

  it("预演之后多了会当场固定提成的单：格没变，指纹也对不上，要重新预演", async () => {
    await prisma.project.update({ where: { id: "o-jia" }, data: { commissionOfflinePendingAt: 北京(5) } });
    const 表 = await 表of({ 主表: { "o-jia": { 结算确认状态: "已确认" } } });
    const 预 = await 比(表, 财务, true);
    expect(预.会固定).toEqual([]);
    await prisma.project.update({ where: { id: "o-jia" }, data: { commissionOfflinePendingAt: null } });
    expect(await 开(表, { 带确认: true, 指纹: 预.指纹 })).toMatchObject({ ok: false, error: expect.stringMatching(/重新预演/) });
    const 再 = await 比(表, 财务, true);
    expect([再.会固定, 再.格们]).toEqual([["o-jia"], 预.格们]);
    expect(好(await 开(表, { 带确认: true, 指纹: 再.指纹 })).批次Id).not.toBeNull();
  });

  it("开批之后、写到之前有人在页面改：那一步不写、列出，以页面为准；这一单后面的不做，别的单照写", async () => {
    const o = 好(await 开(await 表of({ 主表: { "o-bing": { 居间费: 25 }, "o-jia": { 结算金额: 905 } }, 回款: { "p-1": { 回款金额: 130 } } })));
    await prisma.entProjectPayment.update({ where: { id: "p-1" }, data: { amount: 120 } });
    const r = 好(await 接着写(o.批次Id!));
    expect(r.没写.map((x) => [x.行编号, x.字段, x.因])).toEqual([["p-1", ["回款金额"], 页面改过话], ["o-jia", ["结算金额"], expect.stringMatching(/前面一步/)]]);
    expect([(await 款("p-1")).amount, (await 单("o-jia")).settleAmount, (await 单("o-bing")).brokerFee]).toEqual([120, 900.5, 25]);
  });

  it.each([
    ["已开票金额", "o-ding", { 已开票金额: 50 }], ["结算底价", "o-bing", { 结算底价: 50 }], ["可开票金额", "o-bing", { 可开票金额: 460 }], ["居间费", "o-bing", { 居间费: 25 }],
  ] as const)("开批之后、写到之前有人改了合同币种：%s 不写、列出", async (字段, id, 改) => {
    const o = 好(await 开(await 表of({ 主表: { [id]: 改 } })));
    await prisma.project.update({ where: { id }, data: { contractCurrency: "USD" } });
    const 前 = await 业务();
    expect(好(await 接着写(o.批次Id!)).没写.map((x) => [x.行编号, x.字段, x.因])).toEqual([[id, [字段], 页面改过话]]);
    expect(await 业务()).toBe(前);
  });

  it("录了合同的单：币种看合同明细，开批之后改了主合同的币种，已开票、底价跟着结算一起不写", async () => {
    await prisma.entProjectInvoice.deleteMany({ where: { projectId: "o-jia" } });
    const o = 好(await 开(await 表of({ 主表: { "o-jia": { 结算底价: 710, 已开票金额: 50 } } })));
    await prisma.entProjectContract.update({ where: { id: "k-1" }, data: { currency: "USD" } });
    const 前 = await 业务();
    expect(好(await 接着写(o.批次Id!)).没写.map((x) => x.因)).toEqual([页面改过话]);
    expect(await 业务()).toBe(前);
  });

  it("合同明细只改一份的币种、另一份减款还是原币种：改完会混币，这一行不写（和页面改合同同一条拦）", async () => {
    const r = await 写({ 合同: { "k-1": { 合同币种: "USD" } } });
    expect(r.没写.map((x) => x.因)).toEqual([减款混币话]);
    expect(await prisma.entProjectContract.findUnique({ where: { id: "k-1" } })).toMatchObject({ currency: "CNY" });
  });

  it("合同币种是这一批自己改的（主表的、合同明细的）：后面几步照写，不当成系统改过", async () => {
    await prisma.entProjectContract.delete({ where: { id: "k-2" } }); // 别币种的减款留着会混币，改合同本身就拒，上一条单测
    const r = await 写({ 主表: { "o-bing": { 合同币种: "USD", 居间费: 25, 结算底价: 50, 可开票金额: 460 }, "o-jia": { 结算底价: 710 } }, 合同: { "k-1": { 合同币种: "USD" } } });
    expect(r.没写).toEqual([]);
    expect([await 单("o-bing"), await 提成("o-bing"), await 提成("o-jia")]).toMatchObject([{ contractCurrency: "USD", brokerFee: 25, invoiceAmountOverride: 460 }, { basePrice: 50, basePriceCurrency: "USD" }, { basePrice: 710 }]);
  });

  it("合同那几格全空、项目是美元：导出写着美元，只填合同金额（币种不填或填一样的）都按美元记", async () => {
    await prisma.project.updateMany({ where: { id: { in: ["o-yi", "o-bing"] } }, data: { currency: "USD", contractAmount: null, contractCurrency: null, brokerFee: null } });
    expect((await 写({ 主表: { "o-yi": { 合同金额: 300 }, "o-bing": { 合同金额: 400, 合同币种: "USD" } } })).没写).toEqual([]);
    expect([await 单("o-yi"), await 单("o-bing")]).toMatchObject([{ contractAmount: 300, contractCurrency: "USD" }, { contractAmount: 400, contractCurrency: "USD" }]);
  });

  it("可开票金额：同一单先改居间费再写可开票，中间断开再续写，不当成系统改过", async () => {
    const o = 好(await 开(await 表of({ 主表: { "o-bing": { 居间费: 25, 可开票金额: 460 } } })));
    expect(好(await 接着写(o.批次Id!, 财务, 0))).toMatchObject({ 完了: false, 写成步: 1 });
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 完了: true, 写成步: 2, 没写: [] });
    expect(await 单("o-bing")).toMatchObject({ brokerFee: 25, invoiceAmountOverride: 460 });
  });
});

describe("断了能续、只有一个能进", () => {
  it("写到一半抛错：前面的不重写、日志不重复，再调一次写完；记账和写库同一笔，抛错那步两边都没有", async () => {
    const o = 好(await 开(await 表of({ 主表: { "o-bing": { 居间费: 25 } }, 合同: { "k-1": { 合同金额: 1100 } }, 回款: { "p-1": { 回款金额: 130 } } })));
    mocks.坏 = async () => { throw new 库忙错误(new Error("忙")); };
    await expect(接着写(o.批次Id!)).rejects.toThrow();
    const 中 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: o.批次Id! } });
    expect([中.status, 中.cursor, await prisma.entImportRow.count(), (await 款("p-1")).amount]).toEqual(["applying", 2, 2, 100.1]);
    mocks.坏 = null;
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 完了: true, 写成步: 3, 没写: [] });
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 完了: true, 写成步: 3 });
    expect(await prisma.auditLog.count({ where: { action: { in: ["contract-update", "recon-payment", "recon-money"] } } })).toBe(3);
  });

  it("记账那一下失败：业务也不落库", async () => {
    const o = 好(await 开(await 表of({ 主表: { "o-bing": { 居间费: 25 } } })));
    await prisma.$executeRawUnsafe(`CREATE TRIGGER 坏账 BEFORE INSERT ON EntImportRow BEGIN SELECT RAISE(ABORT, '坏'); END`);
    try { expect(好(await 接着写(o.批次Id!)).没写.map((x) => x.因)).toEqual([expect.stringMatching(/出错/)]); } finally { await prisma.$executeRawUnsafe("DROP TRIGGER 坏账"); }
    expect((await 单("o-bing")).brokerFee).toBe(20);
    expect(await prisma.auditLog.count({ where: { action: "recon-money" } })).toBe(0);
  });

  it("两个人同时开：只成一个，后到的说谁在写；断了 5 分钟：别人能开新的，另一位财务不能接，本人和系统管理员能接", async () => {
    const 表 = await 表of({ 主表: { "o-bing": { 居间费: 25, 可开票金额: 460 } } });
    const 俩 = await Promise.all([开(表), 开(表, {}, 管)]);
    expect(俩.filter((x) => x.ok).length).toBe(1);
    expect(俩.find((x) => !x.ok)).toMatchObject({ error: expect.stringMatching(/正在写入/) });
    const id = (俩.find((x) => x.ok) as { 批次Id: string }).批次Id;
    await prisma.entImportBatch.update({ where: { id }, data: { userId: 财务.id, mapping: "别的进程" } });
    expect(await 接着写(id)).toMatchObject({ ok: false, error: expect.stringMatching(/别处/) });
    过(断了毫秒 + 1000);
    const 财2 = await 造人("fin2", "SALES", "admin");
    await prisma.setting.update({ where: { key: "enterprise.invoice_markers" }, data: { value: JSON.stringify([财务.id, 财2.id]) } });
    开票列表财务.add(财2.id); invalidateSettingsCache(); 忘掉企业版范围();
    expect(await 接着写(id, 财2)).toMatchObject({ ok: false, error: expect.stringMatching(/导入的人/) });
    const 新 = 好(await 开(表, {}, 管));
    expect(await 接着写(id)).toMatchObject({ ok: false, error: expect.stringMatching(/正在写入/) });
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).mapping).toBeNull(); // 旧进程醒来对不上号
    expect(好(await 接着写(新.批次Id!, 管)).写成步).toBe(2);
    expect(好(await 接着写(id)).没写.map((x) => x.因)).toEqual([页面改过话, expect.stringMatching(/前面一步/)]);
  });

  it("写着的时候执行号被接走：这一步整个回滚，不会两边一起写", async () => {
    const o = 好(await 开(await 表of({ 回款: { "p-1": { 回款金额: 130 } } })));
    mocks.坏 = async () => { await prisma.entImportBatch.update({ where: { id: o.批次Id! }, data: { mapping: "接走了" } }); };
    expect(await 接着写(o.批次Id!)).toMatchObject({ ok: false, error: expect.stringMatching(/另一处/) });
    expect([(await 款("p-1")).amount, await prisma.entImportRow.count()]).toEqual([100.1, 0]);
  });

  it("旧的导入续写 / 撤回 / 恢复碰到核对表批次都拒；核对写 只放批次两张表", async () => {
    const r = await 写({ 主表: { "o-bing": { 居间费: 25 } } });
    for (const f of [写一批, 撤回一批, 恢复一批]) await expect(f(r.批次Id, 管)).rejects.toThrow(/核对表/);
    await 以谁的身份(财务.id, async () => {
      await expect(prisma.entImportBatch.create({ data: { source: "recon" } })).rejects.toThrow();
      await expect(核对写(() => prisma.project.update({ where: { id: "o-bing" }, data: { brokerFee: 1 } }))).rejects.toThrow();
    });
  });
});

describe("提成、底价", () => {
  it("不带确认：确认不写、不固定，预演数出会固定几单；带确认再导同一张表只写确认、固定一次，和预演对得上", async () => {
    const 表 = await 表of({ 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" } } });
    const 预 = await 比(表);
    expect([预.会固定, 预.格们.find((g) => g.字段 === "结算确认状态")?.因]).toEqual([["o-jia"], 首批不确认话]);
    expect(计划摘要(预).join("\n")).toMatch(/会当场固定提成 1 单/);
    expect(好(await 接着写(好(await 开(表)).批次Id!))).toMatchObject({ 固定了: 0, 预演会固定: 0 });
    expect([(await 单("o-jia")).settleStatus, (await 提成("o-jia")).fixedAt]).toEqual(["待确认", null]);
    const r = 好(await 接着写(好(await 开(表, { 带确认: true })).批次Id!));
    expect(r).toMatchObject({ 写成步: 1, 固定了: 1, 预演会固定: 1 });
    expect(await 单("o-jia")).toMatchObject({ settleStatus: "已确认", settleAmount: 905 });
    expect(await 提成("o-jia")).toMatchObject({ fixedDeal: 905, fixedBase: 700 });
  });

  const 设两档 = async () => {
    const 溢价分档 = [{ 起: 0, 比例: 30 }, { 起: 100, 比例: 40 }], value = JSON.stringify({ [销售.id]: { 底价比例: 2, 溢价分档 } });
    await prisma.setting.upsert({ where: { key: "entCommissionRatesByUser" }, update: { value }, create: { key: "entCommissionRatesByUser", value } });
    invalidateSettingsCache();
    return 溢价分档;
  };
  it("负责人配了溢价分档（T-0698）：导入确认也按档固定，档位存下来，和预演对得上", async () => {
    const 档 = await 设两档();
    const 表 = await 表of({ 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" } } });
    expect((await 比(表, 财务, true)).会固定).toEqual(["o-jia"]);
    expect(好(await 接着写(好(await 开(表, { 带确认: true })).批次Id!))).toMatchObject({ 固定了: 1, 预演会固定: 1 });
    // 底价 700 × 2% = 14；溢价 205 = 100 × 30% + 105 × 40% = 72
    const c = await 提成("o-jia");
    expect([c.fixedTotal, c.fixedRatePremium, JSON.parse(c.fixedPremiumTiers!), c.fixedTierFxRate]).toEqual([86, null, 档, null]);
  });

  /** o-jia 改成外币结算、汇率要到写入时才取；o-yi 人民币。两单都确认 */
  const 外币一单人民币一单 = async () => {
    await 设两档();
    await prisma.projectNodeLog.create({ data: { projectId: "o-jia", kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 北京(3, 12), userId: 销售.id } as never });
    return 表of({ 主表: { "o-jia": { 结算金额: 905, 结算币种: "USD", 结算底价: 710, 结算确认状态: "已确认" }, "o-yi": { 结算金额: 80, 结算币种: "CNY", 结算底价: 60, 结算确认状态: "已确认" } } });
  };
  const 固定了的 = async () => (await prisma.entCommission.findMany({ where: { fixedAt: { not: null } }, orderBy: { projectId: "asc" } })).map((c) => c.projectId);

  it("按公式提成：同一张表里先补合同金额、居间费再确认，预演按写完的数判会固定哪几单；真要写就拒，不开批（T-0699、T-0836）", async () => {
    const 公式 = { 版本: 1, 行: [{ 项们: [{ 项: "合同金额", 号: "+" }, { 项: "居间费", 号: "-" }], 比例: 10 }], 下限: null, 上限: null };
    for (const [key, v] of [["entCommissionRatesByUser", { [销售.id]: { 口径: "公式" } }], ["entCommissionFormulaByUser", { [销售.id]: 公式 }]] as const) await prisma.setting.create({ data: { key, value: JSON.stringify(v) } });
    const { 写能力开关 } = await import("@/lib/capability-store");
    await 写能力开关("settle-pick", true);
    invalidateSettingsCache();
    const 结 = { 结算金额: 800, 结算币种: "CNY", 结算确认状态: "已确认" };
    const 表 = await 表of({ 主表: { "o-yi": { 合同金额: 900, 合同币种: "CNY", 居间费: 100, ...结 }, "o-bing": { 合同币种: "USD", ...结 }, "o-jia": { 结算确认状态: "已确认" } }, 合同: { "k-1": { 合同金额: 1200 } } });
    const 预 = await 比(表, 财务, true);
    expect([[...预.会固定].sort(), Object.values(预.不固定)]).toEqual([["o-jia", "o-yi"], [1]]);
    // T-0836：开关开着，带确认的一律不开批（原来这里会照写，已确认的单会拿旧数固定）
    const 开了 = await 开(表, { 带确认: true });
    await 写能力开关("settle-pick", undefined);
    expect(开了).toMatchObject({ ok: false, error: expect.stringContaining("数会错") });
    expect(await prisma.entImportBatch.count()).toBe(0);
  });
  it("按公式提成、已确认没固定的单补齐合同金额：预览写明不会自动固定；开关关着没有这句；脚本带 --with-confirm 时开关开着直接拒（T-0699）", async () => {
    for (const [key, v] of [["entCommissionRatesByUser", { [销售.id]: { 口径: "公式" } }], ["entCommissionFormulaByUser", { [销售.id]: { 版本: 1, 行: [{ 项们: [{ 项: "合同金额", 号: "+" }], 比例: 10 }], 下限: null, 上限: null } }]] as const) await prisma.setting.create({ data: { key, value: JSON.stringify(v) } });
    const { 写能力开关 } = await import("@/lib/capability-store");
    const { 带确认拒话, 补齐不固定话 } = await import("@/packs/finance/lib/recon-formula-note");
    await prisma.project.update({ where: { id: "o-bing" }, data: { settleAmount: 800, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(1_700_013_600_000), ownerId: 销售.id } });
    invalidateSettingsCache();
    const 表 = await 表of({ 主表: { "o-bing": { 居间费: 25 } } });
    const 有 = async () => (await 比(表, 财务, false)).提示.filter((t) => t === 补齐不固定话(1));
    expect([await 有(), 带确认拒话()]).toEqual([[], null]);
    await 写能力开关("settle-pick", true); invalidateSettingsCache();
    expect(await 有()).toHaveLength(1);
    expect(补齐不固定话(1)).toMatch(/不会自动固定提成.*撤销结算确认.*再确认/);
    expect(带确认拒话()).toContain("--with-confirm");
    await 写能力开关("settle-pick", undefined);
  });
  it("写到一半开了「每人选」：手上这一单写完就停，后面的单不写，再接着写就拒（T-0836）", async () => {
    const { 写能力开关 } = await import("@/lib/capability-store");
    const o = 好(await 开(await 表of({ 主表: { "o-jia": { 居间费: 15 }, "o-yi": { 结算金额: 80, 结算币种: "CNY", 结算底价: 60, 结算确认状态: "已确认" } }, 回款: { "p-1": { 回款金额: 110.1 } } }), { 带确认: true }));
    // 开关是别人在别处开的：不在这一批的写入范围里跑
    mocks.坏 = AsyncResource.bind(async () => { mocks.坏 = null; await 写能力开关("settle-pick", true); });
    const r = 好(await 接着写(o.批次Id!));
    const 再 = await 接着写(o.批次Id!);
    await 写能力开关("settle-pick", undefined);
    expect([r.完了, r.没写, (await 款("p-1")).amount, (await 单("o-yi")).settleStatus]).toEqual([false, [], 110.1, null]);
    expect(再).toMatchObject({ ok: false, 不能写: true });
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 完了: true, 没写: [] });
  });
  it("溢价分档、外币、汇率写入时才取：预演列进会固定并标「取到汇率后会固定」，取到了就逐单对得上", async () => {
    const 表 = await 外币一单人民币一单();
    const 预 = await 比(表, 财务, true);
    expect([[...预.会固定].sort(), 预.取到汇率后会固定, 预.不固定]).toEqual([["o-jia", "o-yi"], ["o-jia"], {}]);
    const 摘 = 计划摘要(预);
    expect(摘).toContain("会固定提成｜o-jia｜取到汇率后会固定");
    expect(摘).toContain("会固定提成｜o-yi");
    const 取汇率 = 汇(7.1), o = 好(await 开(表, { 带确认: true, 取汇率, 指纹: 预.指纹 }));
    expect(好(await 接着写(o.批次Id!, 财务, undefined, 取汇率))).toMatchObject({ 没写: [], 固定了: 2, 预演会固定: 2, 没固定: [] });
    expect(await 固定了的()).toEqual([...预.会固定].sort());
    expect(await 提成("o-jia")).toMatchObject({ fixedTierFxRate: 7.1, fixedDeal: 905, fixedBase: 710 });
  });

  it("同上，开始写时取不到汇率：这一单不写、不固定，从名单退到不固定；别的单照固定", async () => {
    const 表 = await 外币一单人民币一单();
    const o = 好(await 开(表, { 带确认: true }));
    expect([o.计划.会固定, o.计划.取到汇率后会固定, o.计划.不固定]).toEqual([["o-yi"], [], { [没取到汇率不固定话]: 1 }]);
    expect(o.计划.格们.filter((g) => g.订单编号 === "o-jia").every((g) => g.结果 === "不写" && g.因 === 外币缺汇率话)).toBe(true);
    expect(好(await 接着写(o.批次Id!))).toMatchObject({ 固定了: 1, 预演会固定: 1, 没固定: [] });
    expect(await 固定了的()).toEqual(["o-yi"]);
    expect(await 单("o-jia")).toMatchObject({ settleAmount: 900.5, settleCurrency: "CNY" });
  });

  it("同上，开批时取到、写到那一步又取不到：结果里列出哪一单没固定", async () => {
    const o = 好(await 开(await 外币一单人民币一单(), { 带确认: true, 取汇率: 汇(7.1) }));
    const r = 好(await 接着写(o.批次Id!));
    expect(r).toMatchObject({ 固定了: 1, 预演会固定: 2, 没固定: ["o-jia"] });
    expect([...new Set(r.没写.map((x) => x.订单编号))]).toEqual(["o-jia"]);
    expect(await 固定了的()).toEqual(["o-yi"]);
  });

  it("溢价分档、外币没有赢单日汇率：已确认单补底价照写、不固定，预演按缺汇率数", async () => {
    await 设两档();
    await prisma.project.update({ where: { id: "o-ding" }, data: { contractCurrency: "USD", settleCurrency: "USD" } });
    const 表 = await 表of({ 主表: { "o-ding": { 结算底价: 500 } } });
    const 预 = await 比(表, 财务, true);
    expect([预.会固定, 预.不固定]).toEqual([[], { [`缺 USD 的${没固定原因.缺赢单汇率.slice(1)}`]: 1 }]);
    expect(好(await 接着写(好(await 开(表, { 带确认: true })).批次Id!))).toMatchObject({ 没写: [], 固定了: 0, 预演会固定: 0 });
    expect(await 提成("o-ding")).toMatchObject({ basePrice: 500, fixedAt: null, fixedTotal: null });
  });

  // T-0807：外币单只填「结算确认」、没动结算金额，和改了金额的同一规矩
  const 确 = { 结算确认状态: "已确认" };
  const 汇率行 = () => prisma.entProjectFx.findMany({ where: { projectId: "o-jia" } });
  /** o-jia 已经填好美元结算、待确认，库里没有汇率；负责人配两档 = 没有汇率就固定不了提成 */
  const 外币待确认 = async (知道哪天 = true) => {
    await 设两档();
    await prisma.project.update({ where: { id: "o-jia" }, data: { settleCurrency: "USD" } });
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { basePriceCurrency: "USD" } });
    if (知道哪天) await prisma.projectNodeLog.create({ data: { projectId: "o-jia", kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 北京(3, 12), userId: 销售.id } as never });
  };
  const 没动 = async () => expect([await 汇率行(), await 单("o-jia"), await 提成("o-jia")]).toMatchObject([[], { settleStatus: "待确认", settleConfirmedAt: null }, { fixedAt: null }]);

  it("外币只填确认、知道赢单日：预演要写；写完汇率、确认、提成都在；撤回后汇率留着、解锁，和改了金额的一样", async () => {
    await 外币待确认();
    const 取汇率 = 汇(7.1), 结果: unknown[] = [];
    for (const 改 of [确, { ...确, 结算金额: 905 }]) {
      const 表 = await 表of({ 主表: { "o-jia": 改 } });
      const 预 = await 比(表, 财务, true);
      expect(预.格们.every((g) => g.结果 === "要写")).toBe(true);
      expect([预.外币缺汇率, 预.取到汇率后会固定]).toEqual([[{ 订单编号: "o-jia", 币种: "USD", 日: 北京日(北京(3, 12)) }], ["o-jia"]]);
      expect(计划摘要(预).join("\n")).toMatch(/外币结算缺汇率｜o-jia｜USD｜写之前按进订单那天自动取/);
      const o = 好(await 开(表, { 带确认: true, 取汇率, 指纹: 预.指纹 }));
      const r = 好(await 接着写(o.批次Id!, 财务, undefined, 取汇率));
      expect(r).toMatchObject({ 没写: [], 固定了: 1, 预演会固定: 1, 没固定: [] });
      const p = await 单("o-jia");
      expect(p.settleStatus).toBe("已确认");
      expect(await 汇率行()).toMatchObject([{ currency: "USD", rate: 7.1, day: 北京日(北京(3, 12)), source: "auto", confirmedById: 财务.id, confirmedAt: p.settleConfirmedAt }]);
      expect(await 提成("o-jia")).toMatchObject({ fixedTierFxRate: 7.1, fixedAt: p.settleConfirmedAt });
      expect(好(await 撤(r.批次Id)).留下).toEqual([]);
      expect([await 单("o-jia"), await 提成("o-jia")]).toMatchObject([{ settleStatus: "待确认", settleAmount: 900.5 }, { fixedAt: null }]);
      结果.push((await 汇率行()).map(({ rate, day, rateDay, source, confirmedAt, confirmedById }) => ({ rate, day, rateDay, source, confirmedAt, confirmedById })));
      await prisma.entProjectFx.deleteMany();
      过(1000);
    }
    expect(结果[0]).toEqual(结果[1]);
    expect(结果[0]).toMatchObject([{ rate: 7.1, confirmedAt: null, confirmedById: null }]);
  });

  it("外币只填确认、不知道赢单日：拒，不取、不落汇率；同一单别的格照写", async () => {
    await 外币待确认(false);
    const 取汇率 = 汇(7.1), 表 = await 表of({ 主表: { "o-jia": { ...确, 可开票金额: 460 } } });
    await prisma.entProjectInvoice.deleteMany({ where: { projectId: "o-jia" } });
    const o = 好(await 开(表, { 带确认: true, 取汇率 }));
    expect(o.计划.格们.find((g) => g.字段 === "结算确认状态")).toMatchObject({ 结果: "不写", 因: 外币缺汇率话 });
    expect(o.计划.外币缺汇率).toEqual([{ 订单编号: "o-jia", 币种: "USD", 日: null }]);
    expect(取汇率.fetchImpl).not.toHaveBeenCalled();
    if (o.批次Id) 好(await 接着写(o.批次Id, 财务, undefined, 取汇率));
    await 没动();
  });

  it("外币只填确认、接口取不到：开批时取不到整单不写；开批取到、写那步取不到也拒，汇率和确认都不落", async () => {
    await 外币待确认();
    const 表 = await 表of({ 主表: { "o-jia": 确 } });
    const o = 好(await 开(表, { 带确认: true }));
    expect([o.批次Id, o.计划.格们.map((g) => [g.结果, g.因]), o.计划.会固定, o.计划.不固定]).toEqual([null, [["不写", 外币缺汇率话]], [], { [没取到汇率不固定话]: 1 }]);
    await 没动();
    const 二 = 好(await 开(表, { 带确认: true, 取汇率: 汇(7.1) }));
    expect(好(await 接着写(二.批次Id!))).toMatchObject({ 写成步: 0, 固定了: 0, 没固定: ["o-jia"], 没写: [{ 字段: ["结算确认状态"], 因: expect.stringMatching(/汇率未取到/) }] });
    await 没动();
  });

  it("外币只填确认、记账那一下失败：汇率、确认、提成一起回滚", async () => {
    await 外币待确认();
    const 取汇率 = 汇(7.1), o = 好(await 开(await 表of({ 主表: { "o-jia": 确 } }), { 带确认: true, 取汇率 }));
    await prisma.$executeRawUnsafe(`CREATE TRIGGER 坏账 BEFORE INSERT ON EntImportRow BEGIN SELECT RAISE(ABORT, '坏'); END`);
    try { expect(好(await 接着写(o.批次Id!, 财务, undefined, 取汇率)).没写.map((x) => x.因)).toEqual([expect.stringMatching(/出错/)]); } finally { await prisma.$executeRawUnsafe("DROP TRIGGER 坏账"); }
    await 没动();
  });

  it.each(["开批之后", "正在取的那一下"])("外币只填确认、%s有人手填了汇率：照手填的确认和固定，不覆盖", async (何时) => {
    await 外币待确认();
    const 取汇率 = 汇(7.1), o = 好(await 开(await 表of({ 主表: { "o-jia": 确 } }), { 带确认: true, 取汇率 }));
    const 手填 = () => 回款汇率写(async () => { await prisma.entProjectFx.create({ data: { projectId: "o-jia", currency: "USD", day: 北京日(北京(3, 12)), rate: 6.5, source: "manual", manualReason: "合同约定" } }); }); // 取的那一下在财务（只读管理员）的身份里，要放行才写得进
    if (何时 === "开批之后") await 手填();
    const 原取 = 取汇率.fetchImpl as unknown as (u: string) => Promise<Response>;
    const 边取边填 = vi.fn(async (u: string) => { if (!(await 汇率行()).length) await 手填(); return 原取(u); });
    const r = 好(await 接着写(o.批次Id!, 财务, undefined, { ...取汇率, fetchImpl: 边取边填 as never }));
    expect(边取边填).toHaveBeenCalledTimes(何时 === "开批之后" ? 0 : 1);
    expect(r).toMatchObject({ 没写: [], 固定了: 1 });
    expect(await 汇率行()).toMatchObject([{ rate: 6.5, source: "manual", manualReason: "合同约定", confirmedById: 财务.id }]);
    expect(await 提成("o-jia")).toMatchObject({ fixedTierFxRate: 6.5 });
  });

  it("外币只填确认、不带确认：确认暂缓，不为它取汇率，同一单别的格照写", async () => {
    await 外币待确认();
    await prisma.entProjectContract.deleteMany({ where: { projectId: "o-jia" } });
    const o = 好(await 开(await 表of({ 主表: { "o-jia": { ...确, 居间费: 25 } } })));
    expect(o.计划.格们.map((g) => [g.字段, g.结果]).sort()).toEqual([["居间费", "要写"], ["结算确认状态", "暂缓"]].sort());
    expect(计划摘要(o.计划).join("\n")).not.toContain("外币结算缺汇率"); // 不取，就不说会自动取
    expect(好(await 接着写(o.批次Id!)).没写).toEqual([]);
    expect((await 单("o-jia")).brokerFee).toBe(25);
    await 没动();
  });

  it("人民币、汇率开关关着、已有汇率：只填确认照旧确认，一次都不取", async () => {
    await 外币待确认();
    for (const 况 of ["人民币", "关着", "已有"]) {
      await prisma.project.update({ where: { id: "o-jia" }, data: { settleCurrency: 况 === "人民币" ? "CNY" : "USD", settleStatus: "待确认", settleConfirmedAt: null } });
      if (况 === "已有") await prisma.entProjectFx.create({ data: { projectId: "o-jia", currency: "USD", day: 北京日(北京(3, 12)), rate: 6.8 } });
      await 拨(...开关们.filter((k) => 况 !== "关着" || k !== "payment-fx"));
      const 取汇率 = 汇(7.1), 表 = await 表of({ 主表: { "o-jia": 确 } });
      expect((await 比(表, 财务, true)).外币缺汇率).toEqual([]);
      expect(好(await 接着写(好(await 开(表, { 带确认: true, 取汇率 })).批次Id!, 财务, undefined, 取汇率)).没写).toEqual([]);
      expect((await 单("o-jia")).settleStatus).toBe("已确认");
      expect(取汇率.fetchImpl).not.toHaveBeenCalled();
      expect((await 汇率行()).map((x) => x.rate)).toEqual(况 === "已有" ? [6.8] : []);
    }
  });

  it("线下已结清、待判定：带确认写了也不固定、标记不变，预演按原因数；没底价的也数", async () => {
    await prisma.project.update({ where: { id: "o-jia" }, data: { commissionOfflineSettledAt: 北京(5) } });
    await 造单("o-wu", 销售.id, { settleAmount: 50, settleCurrency: "CNY", settleStatus: "待确认", commissionOfflinePendingAt: 北京(5) });
    await prisma.entCommission.create({ data: { projectId: "o-wu", basePrice: 10, basePriceCurrency: "CNY", updatedById: 财务.id } });
    await 造单("o-ji", 销售.id, { settleAmount: 60, settleCurrency: "CNY", settleStatus: "待确认" });
    const 确 = { 结算确认状态: "已确认" };
    const 表 = await 表of({ 主表: { "o-jia": 确, "o-wu": 确, "o-ji": 确 } });
    const 预 = await 比(表, 财务, true);
    expect([预.会固定, Object.values(预.不固定)]).toEqual([[], [1, 1, 1]]);
    expect(好(await 接着写(好(await 开(表, { 带确认: true })).批次Id!))).toMatchObject({ 写成步: 3, 固定了: 0 });
    expect([(await 单("o-jia")).commissionOfflineSettledAt, (await 提成("o-jia")).fixedAt, (await 提成("o-wu")).fixedAt]).toEqual([北京(5), null, null]);
  });

  it("底价：库里 0 当没填能补；开批后本人填了就不盖；提成已固定的单改居间费，提成整行不变", async () => {
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { basePrice: 0, updatedById: 销售.id } });
    await 写({ 主表: { "o-jia": { 结算底价: 650 } } });
    expect(await 提成("o-jia")).toMatchObject({ basePrice: 650, updatedById: 财务.id });
    const o = 好(await 开(await 表of({ 主表: { "o-jia": { 结算底价: 660 } } })));
    await prisma.entCommission.update({ where: { projectId: "o-jia" }, data: { updatedById: 销售.id } });
    expect(好(await 接着写(o.批次Id!)).没写).toHaveLength(1);
    expect((await 提成("o-jia")).basePrice).toBe(650);
    await prisma.entCommission.create({ data: { projectId: "o-bing", basePrice: 300, updatedById: 财务.id, fixedAt: 北京(11), fixedTotal: 5 } });
    const 前 = await 提成("o-bing");
    await 写({ 主表: { "o-bing": { 居间费: 25, 合同金额: 550 } } });
    expect(await 提成("o-bing")).toEqual(前);
  });
});

describe("外币", () => {
  it("回款换币种：旧的手填汇率不留，取到用新的、取不到待补；改成人民币汇率各列清空；同一行填了新汇率用新的", async () => {
    await prisma.entProjectPayment.update({ where: { id: "p-3" }, data: { fxManual: true, fxManualReason: "手填", fxSource: "manual" } });
    const 各 = async (改: Record<string, string | number>) => { await 写({ 回款: { "p-3": 改 } }); return 款("p-3"); };
    expect(await 各({ 回款币种: "EUR" })).toMatchObject({ currency: "EUR", fxRate: null, fxManual: false, fxManualReason: null });
    await 写({ 回款: { "p-3": { 回款币种: "USD" } } }, { 取汇率: 汇(6.9) });
    expect(await 款("p-3")).toMatchObject({ currency: "USD", fxRate: 6.9, fxManual: false });
    expect(await 各({ 回款币种: "GBP", 汇率: 9.1 })).toMatchObject({ currency: "GBP", fxRate: 9.1, fxManual: true });
    expect(await 各({ 回款日期: 北京日(北京(6, 8)) })).toMatchObject({ fxRate: 9.1, fxManual: true });
    expect(await 各({ 回款币种: "CNY" })).toMatchObject({ currency: "CNY", fxRate: null, fxRateDay: null, fxSource: null, fxManual: false });
  });

  it("新函数 B：已确认的、金额不对的、销售自己都拒，库不变", async () => {
    const 前 = await 业务();
    const 改 = (u: 人, id: string, x: object) => 以谁的身份(u.id, () => 核对改回款(u, id, x, { deps: 无网 }));
    for (const r of [await 改(财务, "p-2", { amount: 5 }), await 改(财务, "p-1", { amount: -5 }), await 改(销售, "p-1", { amount: 5 })]) expect(r.ok).toBe(false);
    expect(await 业务()).toBe(前);
  });

  it("外币结算缺汇率：不知道哪天进的订单，预演整单不写；知道哪天但取不到，写之前整单停、别的单照写", async () => {
    const 改: 填 = { 主表: { "o-jia": { 结算币种: "USD" }, "o-bing": { 居间费: 25 } }, 回款: { "p-1": { 回款金额: 130 } } };
    const 预 = await 比(await 表of(改));
    expect(预.外币缺汇率).toEqual([{ 订单编号: "o-jia", 币种: "USD", 日: null }]);
    expect(预.格们.filter((g) => g.订单编号 === "o-jia").map((g) => [g.结果, g.因])).toEqual([["不写", 外币缺汇率话], ["不写", 外币缺汇率话]]);
    expect(计划摘要(预).join("\n")).toMatch(/外币结算缺汇率｜o-jia｜USD/);
    await prisma.projectNodeLog.create({ data: { projectId: "o-jia", kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 北京(3, 12), userId: 销售.id } as never });
    expect((await 比(await 表of(改))).外币缺汇率[0].日).toBe(北京日(北京(3, 12)));
    const r = await 写(改);
    expect([r.写成步, (await 单("o-jia")).settleCurrency, (await 款("p-1")).amount, (await 单("o-bing")).brokerFee]).toEqual([1, "CNY", 100.1, 25]);
    expect((await 写({ 主表: { "o-jia": { 结算币种: "USD" } } }, { 取汇率: 汇(7.1) })).没写).toEqual([]);
    expect(await prisma.entProjectFx.findFirst({ where: { projectId: "o-jia" } })).toMatchObject({ currency: "USD", rate: 7.1 });
    expect((await 单("o-jia")).settleCurrency).toBe("USD");
  });
});

describe("撤回", () => {
  it("整批撤：每一行每一列都回到导入前（含原来是空的、作废的）；撤过不能再撤；断了能接着撤", async () => {
    const 前 = await 业务();
    const 改: 填 = { ...各改一格, 主表: { ...各改一格.主表, "o-yi": { 结算金额: 80, 结算币种: "CNY", 结算底价: 60 } } };
    delete (改.回款!["p-1"] as Record<string, unknown>).财务确认;
    const r = await 写(改);
    expect(await 业务()).not.toBe(前);
    过(1000);
    expect(好(await 撤(r.批次Id, 财务, 0))).toMatchObject({ 完了: false, 撤了步: 1 });
    expect(好(await 撤(r.批次Id, 财务))).toMatchObject({ 完了: true, 留下: [] });
    const 去空底价 = (s: string) => { const x = JSON.parse(s); x[1] = x[1].filter((c: { basePrice: number | null }) => c.basePrice !== null); return x; };
    expect(去空底价(await 业务())).toEqual(去空底价(前)); // o-yi 原来没有提成行，撤完留一行空的
    expect(await 撤(r.批次Id)).toMatchObject({ ok: false, error: expect.stringMatching(/已经撤回过/) });
  });

  it("后来被人改过的那格留着、列出，同一步别的格照还", async () => {
    const r = await 写({ 合同: { "k-1": { 合同号: "HT-9", 合同金额: 1100 } }, 主表: { "o-bing": { 居间费: 25 } } });
    await prisma.entProjectContract.update({ where: { id: "k-1" }, data: { amount: 1200 } });
    const u = 好(await 撤(r.批次Id, 财务));
    expect(u.留下.map((x) => [x.行编号, x.字段])).toEqual([["k-1", ["合同金额"]]]);
    expect(await prisma.entProjectContract.findUnique({ where: { id: "k-1" } })).toMatchObject({ contractNo: "HT-1", amount: 1200 });
    expect((await 单("o-bing")).brokerFee).toBe(20);
  });

  it("写了结算、回款，之后有人在页面确认、提成固定：不撤，整行不变", async () => {
    const r = await 写({ 主表: { "o-jia": { 结算金额: 905 } }, 回款: { "p-1": { 回款金额: 130 } } });
    await 以谁的身份(财务.id, async () => {
      好(await 确认结算(财务, "o-jia", { 结算金额: 905, 币种: "CNY", 底价: 700 }));
      好(await 确认回款(财务, "p-1", new Date(), "cash"));
    });
    expect((await 提成("o-jia")).fixedAt).not.toBeNull();
    const 前 = await 业务();
    expect(好(await 撤(r.批次Id)).留下.map((x) => x.因)).toEqual([expect.stringMatching(/结算已确认/), expect.stringMatching(/回款已确认/)]);
    expect(await 业务()).toBe(前);
  });

  it("批次含确认：财务撤被拒；系统管理员撤，确认和提成一起退回；撤过又重新确认的不撤", async () => {
    const 改: 填 = { 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" } }, 回款: { "p-1": { 财务确认: "已确认（现金，没有凭证）" } } };
    const 前 = await 业务();
    const r = await 写(改, { 带确认: true });
    expect(await 撤(r.批次Id, 财务)).toMatchObject({ ok: false, error: expect.stringMatching(/系统管理员/) });
    expect(好(await 撤(r.批次Id)).留下).toEqual([]);
    expect(await 业务()).toBe(前);
    过(1000);
    const 二 = await 写(改, { 带确认: true });
    await prisma.project.update({ where: { id: "o-jia" }, data: { settleConfirmedAt: new Date(Date.now() + 5000) } });
    expect(好(await 撤(二.批次Id)).留下.map((x) => x.字段)).toEqual([["结算确认状态"], ["结算金额"]]);
    expect(await 单("o-jia")).toMatchObject({ settleStatus: "已确认", settleAmount: 905 });
  });

  it("已确认单补底价固定的提成不自动撤；发票号被别的有效发票用了，作废那张不还", async () => {
    const r = await 写({ 主表: { "o-ding": { 结算底价: 400 } }, 发票: { "i-1": { 状态: "作废", [`!${备注头}`]: "开错了" } } }, { 带确认: true });
    expect(r).toMatchObject({ 固定了: 1, 预演会固定: 1 });
    await prisma.entProjectInvoice.create({ data: { id: "i-9", projectId: "o-bing", amount: 1, currency: "CNY", invoiceNo: "12345678901234567890", noHead: 1 } });
    expect(好(await 撤(r.批次Id)).留下.map((x) => x.因).sort()).toEqual([expect.stringMatching(/固定了提成/), expect.stringMatching(/发票号/)]);
    expect((await 提成("o-ding")).fixedAt).not.toBeNull();
    expect((await prisma.entProjectInvoice.findUniqueOrThrow({ where: { id: "i-1" } })).voidedAt).not.toBeNull();
  });

  it("只改了发票金额：撤之前别的订单用同一张票录了，金额留着、列出，不超过整张", async () => {
    await prisma.entProjectInvoice.update({ where: { id: "i-1" }, data: { amount: 600, orderCount: 2, invoiceTotal: 1000, noHead: 1 } });
    const r = await 写({ 发票: { "i-1": { 发票金额: 400 } } });
    expect(r.没写).toEqual([]);
    await prisma.entProjectInvoice.create({ data: { id: "i-9", projectId: "o-bing", amount: 600, currency: "CNY", invoiceNo: "12345678901234567890", orderCount: 2, invoiceTotal: 1000 } });
    expect(好(await 撤(r.批次Id)).留下.map((x) => [x.行编号, x.字段, x.因])).toEqual([["i-1", ["发票金额"], expect.stringMatching(/发票号/)]]);
    expect((await prisma.entProjectInvoice.findUniqueOrThrow({ where: { id: "i-1" } })).amount).toBe(400);
  });

  it("导入后已经开过票：可开票金额留着、列出，别的格照还；那张票作废了就照还", async () => {
    for (const 作废 of [false, true]) {
      const r = await 写({ 主表: { "o-bing": { 居间费: 25, 可开票金额: 460 } } });
      await prisma.entProjectInvoice.create({ data: { id: "i-9", projectId: "o-bing", amount: 100, currency: "CNY", invoiceNo: "88", noHead: 1, voidedAt: 作废 ? 北京(29) : null } });
      expect(好(await 撤(r.批次Id)).留下.map((x) => [x.字段, x.因])).toEqual(作废 ? [] : [[["可开票金额"], expect.stringMatching(/开过票/)]]);
      expect(await 单("o-bing")).toMatchObject({ brokerFee: 20, invoiceAmountOverride: 作废 ? null : 460 });
      await prisma.entProjectInvoice.delete({ where: { id: "i-9" } });
      await prisma.project.update({ where: { id: "o-bing" }, data: { invoiceAmountOverride: null } });
      过(1000);
    }
  });

  it("页面后来改过结算（同一个数、换了已开票）：只还仍是本批写的那几组", async () => {
    const r = await 写({ 主表: { "o-ding": { 已开票金额: 30 }, "o-bing": { 结算金额: 70, 结算币种: "CNY" } } });
    await 以谁的身份(财务.id, async () => 好(await 填结算(财务, "o-bing", { 结算金额: 70, 币种: "CNY", 已开票金额: 9 })));
    expect(好(await 撤(r.批次Id, 财务)).留下).toEqual([]);
    expect(await 单("o-bing")).toMatchObject({ settleAmount: null, settleStatus: null, invoicedAmount: 9 });
    expect((await 单("o-ding")).invoicedAmount).toBeNull();
  });
});

describe("脚本", () => {
  it("预演 → 写 → 再写 0 处 → 撤；指纹不对不写；屏幕上没有名字和金额", async () => {
    const 夹 = mkdtempSync(path.join(tmpdir(), "recon-t0576-")), 文 = path.join(夹, "a.xlsx"), 根 = path.resolve(__dirname, "..");
    vi.useRealTimers();
    const 出 = 好(await 以谁的身份(管.id, () => 导出核对表(管)));
    writeFileSync(文, 填表(写xlsx(出.表们), { 主表: { "o-bing": { 居间费: 25.75 } } }));
    const 跑 = (...a: string[]) => { const r = spawnSync(path.join(根, "node_modules/.bin/tsx"), ["scripts/ent-recon-import.ts", ...a, "--as", 管.id], { cwd: 根, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1", CONFIRM: "yes" } }); expect(r.stdout + r.stderr).not.toMatch(/25\.75|编造|测试dir/); return r; };
    const 批 = ["--approver", "甲", "--basis", "E-1425", "--backup-dir", 夹];
    const 指 = /指纹 (\w+)/.exec(跑(文).stdout)![1];
    expect(跑(文, "--write", "--fingerprint", "0".repeat(16), ...批).status).toBe(1);
    expect((await 单("o-bing")).brokerFee).toBe(20);
    const w = 跑(文, "--write", "--fingerprint", 指, ...批);
    expect([w.status, w.stderr]).toEqual([0, ""]);
    expect((await 单("o-bing")).brokerFee).toBe(25.75);
    const 批次 = /批次 (\w+)/.exec(w.stdout)![1];
    const u = 跑("--undo", 批次, ...批);
    expect([u.status, (await 单("o-bing")).brokerFee]).toEqual([0, 20]);
    expect(跑("--undo", 批次, ...批).status).toBe(1);
  }, 170_000);

  it("--continue：批次带确认、「每人选结算口径」开着就拒，不备份、不写；关着照常接着写；不带确认的批次不拦（T-0833）", async () => {
    const 夹 = mkdtempSync(path.join(tmpdir(), "recon-t0833-")), 根 = path.resolve(__dirname, "..");
    const { 写能力开关 } = await import("@/lib/capability-store");
    const { 接着写拒话 } = await import("@/packs/finance/lib/recon-formula-note");
    const 确表 = await 表of({ 主表: { "o-jia": { 结算金额: 905, 结算确认状态: "已确认" } } });
    const 带 = 好(await 开(确表, { 带确认: true })).批次Id!;
    await 写能力开关("settle-pick", true);
    const 原 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 带 } });
    // 上线前开的批次没记「带确认」：看步骤里有没有确认结算
    const { 带确认: _记着, ...老 } = JSON.parse(原.report!);
    await prisma.entImportBatch.update({ where: { id: 带 }, data: { report: JSON.stringify(老) } });
    expect(await 接着写拒话(带)).toContain("不能接着写");
    await prisma.entImportBatch.update({ where: { id: 带 }, data: { report: 原.report } });
    vi.useRealTimers();
    const 跑 = () => spawnSync(path.join(根, "node_modules/.bin/tsx"), ["scripts/ent-recon-import.ts", "--continue", 带, "--as", 管.id, "--approver", "甲", "--basis", "E-1425", "--backup-dir", 夹], { cwd: 根, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1", CONFIRM: "yes" } });
    const r = 跑();
    expect([r.status, r.stderr]).toEqual([1, expect.stringContaining("不能接着写")]);
    expect(readdirSync(夹)).toEqual([]);
    expect(await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 带 } })).toEqual(原);
    expect((await 单("o-jia")).settleStatus).not.toBe("已确认");
    await 写能力开关("settle-pick", undefined);
    expect(await 接着写拒话(带)).toBeNull();
    expect(跑().status).toBe(0);
    expect((await 单("o-jia")).settleStatus).toBe("已确认");
    // 写完以后才开「每人选」：看结果照给，不叫人撤回（T-0836）
    await 写能力开关("settle-pick", true);
    expect(await 接着写拒话(带)).toBeNull();
    const 看 = 跑();
    expect([看.status, 看.stderr, 看.stdout]).toEqual([0, "", expect.stringMatching(/写成 \d+ 步，没写成 0 步/)]);
    // 步骤都写完、只差收尾那一笔没成（还停在 applying）：续写只收尾，不拒
    const 完 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 带 } });
    await prisma.entImportBatch.update({ where: { id: 带 }, data: { status: "applying", cursor: 完.total } });
    expect(await 接着写拒话(带)).toBeNull();
    await prisma.entImportBatch.update({ where: { id: 带 }, data: { cursor: 完.total - 1 } });
    expect(await 接着写拒话(带)).toContain("不能接着写");
    await prisma.entImportBatch.update({ where: { id: 带 }, data: { status: 完.status, cursor: 完.cursor, finishedAt: 完.finishedAt } });
    await 写能力开关("settle-pick", undefined);
    const 不带 = 好(await 开(await 表of({ 主表: { "o-bing": { 居间费: 25 } } }))).批次Id!;
    await 写能力开关("settle-pick", true);
    expect(await 接着写拒话(不带)).toBeNull();
    await 写能力开关("settle-pick", undefined);
  }, 170_000);
});

describe("红字发票（财务板块，T-1056）", () => {
  const 板块 = async (开: boolean | undefined) => { await 写能力开关("finance-board", 开); invalidateSettingsCache(); 忘掉企业版范围(); };
  afterEach(() => 板块(undefined));
  const 票 = (x: object) => ({ currency: "CNY", invoiceDate: 北京日(北京(20)), invoiceNo: "RED-1", amount: -50, red: true, ...x });
  const 建 = (x: object = {}, 单号 = "o-jia") => 以谁的身份(财务.id, () => 建发票(财务, 单号, 票(x)));
  const 合 = async () => (await 发票已开票合计(prisma, await 单("o-jia")))!.数;

  it("照记的红字在结果里列出订单和号码：导入改了红字金额、作废了被冲的原票（分单的兄弟行也算）；只改日期不列（T-1396）", async () => {
    await 板块(true);
    const 订单 = (await 单("o-jia")).name, 订单二 = (await 单("o-bing")).name;
    await prisma.entProjectInvoice.create({ data: { id: "r-1", projectId: "o-jia", amount: -50, currency: "CNY", invoiceNo: "R1", invoiceDate: 北京(22), createdAt: 北京(7) } });
    expect((await 写({ 发票: { "r-1": { 开票日期: 北京日(北京(23)) } } })).红字们).toEqual([]);
    过(1000);
    expect((await 写({ 发票: { "r-1": { 发票金额: -77 } } })).红字们).toEqual([{ 订单, 号码: "R1" }]);
    过(1000);
    await prisma.entProjectInvoice.update({ where: { id: "i-1" }, data: { orderCount: 2, invoiceTotal: 700, noHead: 1 } });
    await prisma.entProjectInvoice.createMany({ data: [
      { id: "i-8", projectId: "o-bing", amount: 300, currency: "CNY", invoiceNo: "12345678901234567890", invoiceDate: 北京(20), orderCount: 2, invoiceTotal: 700 },
      { id: "r-2", projectId: "o-jia", amount: -400, currency: "CNY", invoiceNo: "R2", invoiceDate: 北京(22) },
      { id: "r-3", projectId: "o-bing", amount: -300, currency: "CNY", invoiceNo: "R3", invoiceDate: 北京(22) },
    ] });
    const r = await 写({ 发票: { "i-1": { 状态: "作废", [`!${备注头}`]: "开错了" } } });
    expect(r.没写).toEqual([]);
    expect(r.红字们).toEqual([{ 订单, 号码: "R2" }, { 订单: 订单二, 号码: "R3" }]);
  });

  it("照记的红字里的订单名：客户在公海时名字夹的号码打码，和发票列表一样（T-1396）", async () => {
    await 板块(true);
    const { customerId } = await 单("o-jia");
    await prisma.customerPool.create({ data: { customerId } });
    await prisma.project.update({ where: { id: "o-jia" }, data: { name: "编造单13900001234加急" } });
    await prisma.entProjectInvoice.create({ data: { id: "r-2", projectId: "o-jia", amount: -400, currency: "CNY", invoiceNo: "R2", invoiceDate: 北京(22) } });
    const { 红字们 } = await 写({ 发票: { "i-1": { 状态: "作废", [`!${备注头}`]: "开错了" } } });
    expect(红字们.map((x) => x.号码)).toEqual(["R2"]);
    expect(红字们[0].订单).toContain("编造单");
    expect(红字们[0].订单).not.toContain("13900001234");
  });

  it("开关关着：标了红字也不收负数", async () => {
    await 板块(false);
    expect(await 建()).toEqual({ ok: false, error: "发票金额要大于 0" });
  });

  it("开着：标明红字才收负数，不许含几个订单、不许借别的订单的号，已开票合计照减", async () => {
    await 板块(true);
    expect(await 建({ red: undefined })).toEqual({ ok: false, error: "发票金额要大于 0" });
    expect(await 建({ amount: 0 })).toEqual({ ok: false, error: "红字发票的金额要填负数" });
    expect(await 建({ amount: 50 })).toEqual({ ok: false, error: "红字发票的金额要填负数" });
    expect(await 建({ orderCount: 2, invoiceTotal: -100 })).toEqual({ ok: false, error: "红字发票不能填「含几个订单」" });
    expect(await 建({ red: undefined, amount: 30, invoiceNo: "GROUP-1", orderCount: 3, invoiceTotal: 90 }, "o-bing")).toMatchObject({ ok: true });
    expect(await 建({ invoiceNo: "GROUP-1" })).toEqual({ ok: false, error: expect.stringContaining("红字发票要用它自己的号码") });
    const r = 好(await 建());
    expect(await 合()).toBe(350);
    好(await 以谁的身份(财务.id, () => 改发票(财务, r.id, 票({ amount: -60, prevAmount: -50, prevCurrency: "CNY", amountReason: "其他原因：编造原因" }))));
    expect(await 合()).toBe(340);
  });

  it("全额红冲后，列表算的和库里筛的要一样", async () => {
    await 板块(true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache();
    const { 开票条件, 已开票了, 开票状态of } = await import("@/packs/finance/lib/invoiced-state");
    好(await 建({ amount: -(await 合())! }));
    const n = await 合();
    const { 红冲清零号们 } = await import("@/packs/finance/lib/red-zero");
    const 库说已开 = await prisma.project.count({ where: { id: "o-jia", ...开票条件.已开(await 红冲清零号们(prisma)) } });
    expect(await prisma.project.count({ where: { id: "o-jia", ...开票条件.没开(await 红冲清零号们(prisma)) } })).toBe(1);
    await 写能力开关("invoice-by-amount", undefined);
    expect({ n, 库说已开: 库说已开 > 0, 档: 开票状态of(n, 400) }).toEqual({ n: 0, 库说已开: 已开票了({ invoicedAmount: n }, true), 档: "none" });
  });

  it("发票卡数据：开着才带「红字」标记", async () => {
    const 卡 = () => 以谁的身份(财务.id, async () => 凭证卡数据of({ ...财务 }, await 权限组织(), { ...(await 单("o-jia")), 已加入: [] }));
    await 板块(false);
    const 关 = await 卡();
    expect(关?.发票卡).toBeTruthy();
    expect(关!.发票卡).not.toHaveProperty("红字");
    await 板块(true);
    expect((await 卡())!.发票卡.红字).toBe(true);
  });

  it("对账导入一份表里正负都有：合计对；蓝字改成负数照样拦；整批撤能还原", async () => {
    await 板块(true);
    const r = 好(await 建());
    const 前 = await 业务();
    const 批 = await 写({ 发票: { "i-1": { 发票金额: 410 }, [r.id]: { 发票金额: -60 } } });
    expect(批.没写).toEqual([]);
    expect(await 合()).toBe(350);
    好(await 撤(批.批次Id));
    expect(await 业务()).toBe(前);
    for (const 改 of [{ "i-1": { 发票金额: -1 } }, { [r.id]: { 发票金额: 1 } }]) {
      const 计 = await 比(await 表of({ 发票: 改 }));
      expect(计.计数.要写).toBe(0);
    }
  });
});

describe("合同写口的列白名单（T-1808）", () => {
  it("传了表外的列：报错，整笔不写", async () => {
    const 前 = await prisma.entProjectContract.findUniqueOrThrow({ where: { id: "k-1" } });
    expect(() => 改合同("财务", prisma, "k-1", { amount: 1, projectId: "o-bing" } as never)).toThrow("财务包不能改合同的 projectId");
    expect(await prisma.entProjectContract.findUniqueOrThrow({ where: { id: "k-1" } })).toEqual(前);
  });
});
