/**
 * 金额四个开关的写入脚本（T-0485；scripts/ent-money-switches.ts、ent-money-switches-core.ts）：
 *   默认只看不写；一次一个；前置（财务管理、勾过没填金额的单、取汇率、去勾选先于财务确认）不满足就停、一行不写；
 *   写后读回 + 留痕；重复写不动；撤回到原来的样子（没有键就删掉）；写过之后又被人改过的不撤；
 *   开关和日志同一个事务：日志写不进、中途被杀都等于没动；写出的行和设置页、recordAudit 写的一样；
 *   财务确认另查：缺汇率的外币回款、财务名单、T-0573 在不在跑的构建里；
 *   另起一个进程真跑脚本，正在运行的进程几秒内读到新值。
 * 数据全是编的；不连外网（取汇率从参数注入），不依赖今天是哪天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 兜底毫秒 } from "@/lib/capability-store";
import { recordAudit } from "@/lib/audit";
import { 系统操作人 } from "@/lib/project/contract-seed";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 开票按金额开着 } from "@/lib/project-core/invoice-by-amount-switch";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 打开开关, 撤回开关, 看现状, 探汇率, 前一天, 查T0573, type 开关名 } from "../scripts/ent-money-switches-core";
import { 北京日 } from "./helpers/beijing-date";

/** 固定时钟：从纪元起算的某一天（UTC 零点）再加几分钟；不写日历日期 */
const 第几天 = (偏: number, 分 = 0): Date => new Date((10_000 + 偏) * 86_400_000 + 分 * 60_000);

const ROOT = path.resolve(__dirname, "..");
const 键 = (k: 开关名) => `enterprise.cap.${k}`;
const 行 = async (k: 开关名) => (await prisma.setting.findUnique({ where: { key: 键(k) } }))?.value ?? null;
const 日志数 = () => prisma.auditLog.count();
const 参 = { 写: true, 依据: "E-1508 第 09 条", 已备份: "bk-编造", 探: async () => ({ 成: true, 毫秒: 1 }), 查T0573: () => "有" as const };
const 开 = (k: 开关名, 额外: Partial<Parameters<typeof 打开开关>[1]> = {}) => 打开开关(k, { ...参, ...额外 });
const 撤 = (k: 开关名, 额外: Partial<Parameters<typeof 撤回开关>[1]> = {}) => 撤回开关(k, { 写: true, 已备份: "bk-编造2", ...额外 });
const 造项目 = async (extra: Record<string, unknown>) => {
  const u = await prisma.user.create({ data: { email: "s1@x", name: "测试销售甲", title: "", role: "SALES", password: "x" } });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: u.id } });
  return prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", currency: "CNY", ...extra } });
};

/** 写操作日志一律失败（库里拦，走哪个连接、在不在事务里都拦得到）；连还原也做不了 = 写完开关、没记日志就被杀 */
const 坏触发 = ["坏_日志", "坏_删", "坏_改"];
const 日志写不进 = async (还原也不行 = false) => {
  await prisma.$executeRawUnsafe(`CREATE TRIGGER "坏_日志" BEFORE INSERT ON "AuditLog" BEGIN SELECT RAISE(ABORT, '编造的写日志失败'); END`);
  if (!还原也不行) return;
  await prisma.$executeRawUnsafe(`CREATE TRIGGER "坏_删" BEFORE DELETE ON "Setting" BEGIN SELECT RAISE(ABORT, '编造的进程已死'); END`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER "坏_改" BEFORE UPDATE ON "Setting" WHEN OLD."value" = 'true' BEGIN SELECT RAISE(ABORT, '编造的进程已死'); END`);
};
const 拆触发 = async () => { for (const t of 坏触发) await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${t}"`); };

beforeEach(async () => {
  await 拆触发();
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 写能力开关("finance-mgmt", true);
  const 财 = await prisma.user.create({ data: { email: "f1@x", name: "测试财务甲", title: "", role: "ADMIN", password: "x" } });
  await prisma.setting.create({ data: { key: "enterprise.invoice_markers", value: JSON.stringify([财.id]) } });
});
afterEach(async () => { await 拆触发(); vi.restoreAllMocks(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("打开", () => {
  it("只看：不带写，说清要做什么，库里一行不多", async () => {
    const r = await 开("multi-contract", { 写: false });
    expect(r).toMatchObject({ 码: 0, 动了: false });
    expect(await 行("multi-contract")).toBeNull();
    expect(await 日志数()).toBe(0);
  });

  it("四个按顺序各开一次：每次只动自己那一键、读回生效、各记一条带依据和原值的日志", async () => {
    const 生效 = () => [多合同开着(), 回款汇率开着(), 开票按金额开着(), 凭证开着()];
    const 序: 开关名[] = ["multi-contract", "payment-fx", "invoice-by-amount", "finance-proof"];
    for (let i = 0; i < 序.length; i++) {
      expect(await 开(序[i])).toMatchObject({ 码: 0, 动了: true });
      expect(生效()).toEqual([0, 1, 2, 3].map((j) => j <= i));
      const 志 = await prisma.auditLog.findMany({ where: { entityId: 键(序[i]) } });
      expect(志).toHaveLength(1);
      expect(志[0]).toMatchObject({ action: "update", entity: "Setting", userId: "system" });
      expect(志[0].summary).toContain("E-1508 第 09 条");
      expect(JSON.parse(志[0].detail!)).toMatchObject({ 动作: "打开", 前: null, 后: "true", 已备份: "bk-编造" });
    }
  });

  it("重复开：不写、不多记日志", async () => {
    await 开("multi-contract");
    expect(await 开("multi-contract")).toMatchObject({ 码: 0, 动了: false });
    expect(await 日志数()).toBe(1);
  });

  it("财务管理关着：四个都停，一行不写", async () => {
    await 写能力开关("finance-mgmt", false);
    for (const k of ["multi-contract", "payment-fx", "invoice-by-amount", "finance-proof"] as const) {
      expect(await 开(k)).toMatchObject({ 码: 2, 动了: false });
      expect(await 行(k)).toBeNull();
    }
    expect(await 日志数()).toBe(0);
  });

  it("去勾选没开：财务确认停", async () => {
    const r = await 开("finance-proof");
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(r.话.join("\n")).toContain("invoice-by-amount");
    expect(await 行("finance-proof")).toBeNull();
  });

  it("还有勾过已开票、没填金额的单：去勾选停；填了金额就放行", async () => {
    const p = await 造项目({ invoiced: true });
    expect(await 开("invoice-by-amount")).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("invoice-by-amount")).toBeNull();
    await prisma.project.update({ where: { id: p.id }, data: { invoicedAmount: 100 } });
    expect(await 开("invoice-by-amount")).toMatchObject({ 码: 0, 动了: true });
  });

  it("当场取不到汇率：回款汇率停", async () => {
    const r = await 开("payment-fx", { 探: async () => ({ 成: false, 毫秒: 9000, 原因: "timeout" }) });
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("payment-fx")).toBeNull();
  });

  it("没写备份编号：停", async () => {
    expect(await 开("multi-contract", { 已备份: "" })).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("multi-contract")).toBeNull();
  });

  it("库里是认不出的值：停，不盖掉", async () => {
    await prisma.setting.create({ data: { key: 键("multi-contract"), value: "\"yes\"" } });
    expect(await 开("multi-contract")).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("multi-contract")).toBe("\"yes\"");
  });

  it("日志没记上：开关还原成原样，报失败", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await 日志写不进();
    expect(await 开("multi-contract")).toMatchObject({ 码: 1 });
    expect(await 行("multi-contract")).toBeNull();
    expect(多合同开着()).toBe(false);
  });

  it("写日志那一步断了、后面什么都做不了（等于被杀）：键仍为空；原来是 false 的仍是 false；修好后重跑能开", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await 写能力开关("payment-fx", false);
    await 日志写不进(true);
    for (const [k, 原] of [["multi-contract", null], ["payment-fx", "false"]] as const) {
      await 开(k).catch(() => {});
      expect(await 行(k)).toBe(原);
    }
    await 拆触发();
    expect(await 日志数()).toBe(0);
    expect(await 开("multi-contract")).toMatchObject({ 码: 0, 动了: true });
    expect(await 日志数()).toBe(1);
  });

  it("查完到写之间被别人改了：事务里重读发现，停，不盖掉", async () => {
    const r = await 开("payment-fx", { 探: async () => { await 写能力开关("payment-fx", false); return { 成: true, 毫秒: 1 }; } });
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("payment-fx")).toBe("false");
    expect(await 日志数()).toBe(0);
  });

  it("写出的设置行和 写能力开关 一样，日志行和 recordAudit 一样（打开、撤回都是）", async () => {
    const 设 = async () => { const r = await prisma.setting.findUnique({ where: { key: 键("multi-contract") } }); return r && { ...r, updatedAt: null }; };
    await 写能力开关("multi-contract", true);
    const 设置页写的 = await 设();
    await 写能力开关("multi-contract", undefined);
    await 开("multi-contract");
    expect(await 设()).toEqual(设置页写的);
    await 撤("multi-contract");
    const 志 = await prisma.auditLog.findMany();
    expect(志).toHaveLength(2);
    for (const l of 志) {
      const id = await recordAudit({ user: 系统操作人, action: l.action, entity: l.entity, entityId: l.entityId, summary: l.summary, detail: JSON.parse(l.detail!) });
      const 标准 = await prisma.auditLog.findUniqueOrThrow({ where: { id: id! } });
      expect({ ...l, id: "", at: null }).toEqual({ ...标准, id: "", at: null });
    }
  });
});

describe("财务确认的前置", () => {
  const 造回款 = async (extra: Record<string, unknown>) => {
    const p = await 造项目({});
    return prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 100, currency: "USD", paidAt: 第几天(0), ...extra } });
  };
  it("有外币回款没汇率、回款汇率没开：停并说明；补了汇率放行", async () => {
    await 开("invoice-by-amount");
    const x = await 造回款({});
    const r = await 开("finance-proof");
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(r.话.join("\n")).toContain("1 笔外币回款没有汇率");
    expect(await 行("finance-proof")).toBeNull();
    await prisma.entProjectPayment.update({ where: { id: x.id }, data: { fxRate: 7.1 } });
    expect(await 开("finance-proof")).toMatchObject({ 码: 0, 动了: true });
  });
  it("回款汇率开着：缺汇率的由页面拦，不停，但提醒笔数；人民币回款不算", async () => {
    await 开("invoice-by-amount");
    await 开("payment-fx");
    const x = await 造回款({});
    const r = await 开("finance-proof", { 写: false });
    expect(r.码).toBe(0);
    expect(r.话.join("\n")).toContain("1 笔外币回款没有汇率");
    await prisma.entProjectPayment.update({ where: { id: x.id }, data: { currency: "CNY" } });
    expect((await 开("finance-proof", { 写: false })).话.join("\n")).not.toContain("外币回款没有汇率");
  });
  it("财务名单空，或名单里的人都停用了：停", async () => {
    await 开("invoice-by-amount");
    await prisma.user.updateMany({ where: { email: "f1@x" }, data: { active: false } });
    expect(await 开("finance-proof")).toMatchObject({ 码: 2, 动了: false });
    await prisma.setting.deleteMany({ where: { key: "enterprise.invoice_markers" } });
    const r = await 开("finance-proof");
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(r.话.join("\n")).toContain("财务名单");
  });
  it("T-0573：构建里没有就停（写了标记也停）；查不了要显式写 --t0573-已上线；别的开关不查", async () => {
    await 开("invoice-by-amount", { 查T0573: () => "没有" });
    expect(await 行("invoice-by-amount")).toBe("true");
    expect(await 开("finance-proof", { 查T0573: () => "没有", t0573已上线: true })).toMatchObject({ 码: 2, 动了: false });
    const r = await 开("finance-proof", { 查T0573: () => "查不了" });
    expect(r).toMatchObject({ 码: 2, 动了: false });
    expect(r.话.join("\n")).toContain("--t0573-已上线");
    expect(await 开("finance-proof", { 查T0573: () => "查不了", t0573已上线: true })).toMatchObject({ 码: 0, 动了: true });
  });
  it("查构建产物：有标记 / 没有 / 目录不在", () => {
    const d = mkdtempSync(path.join(tmpdir(), "t0573-"));
    try {
      expect(查T0573(d)).toBe("查不了");
      const 块 = path.join(d, ".next/server/chunks");
      mkdirSync(块, { recursive: true });
      expect(查T0573(d)).toBe("查不了"); // 一个 js 都没有，不算查过
      writeFileSync(path.join(块, "a.js"), "let a=1");
      expect(查T0573(d)).toBe("没有");
      writeFileSync(path.join(块, "b.js"), "k({key:`fin-req:${p.id}`})");
      expect(查T0573(d)).toBe("有");
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});

describe("撤回", () => {
  it("原来没有键：撤回后键也没有；重复撤不动；还能再开再撤", async () => {
    for (let i = 0; i < 2; i++) {
      await 开("multi-contract");
      expect(await 撤("multi-contract", { 写: false })).toMatchObject({ 码: 0, 动了: false });
      expect(await 行("multi-contract")).toBe("true");
      expect(await 撤("multi-contract")).toMatchObject({ 码: 0, 动了: true });
      expect(await 行("multi-contract")).toBeNull();
      expect(多合同开着()).toBe(false);
    }
    expect(await 撤("multi-contract")).toMatchObject({ 码: 0, 动了: false });
    expect(await 日志数()).toBe(4);
  });

  it("原来是 false：撤回到 false，不是删键", async () => {
    await 写能力开关("payment-fx", false);
    await 开("payment-fx");
    await 撤("payment-fx");
    expect(await 行("payment-fx")).toBe("false");
  });

  it("撤回时写日志那一步失败：开关不动，还是开的；修好后能撤", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await 写能力开关("payment-fx", false);
    await 开("multi-contract");
    await 开("payment-fx");
    await 日志写不进();
    for (const k of ["multi-contract", "payment-fx"] as const) {
      expect(await 撤(k)).toMatchObject({ 码: 1, 动了: false });
      expect(await 行(k)).toBe("true");
    }
    await 拆触发();
    expect(await 日志数()).toBe(2);
    expect(await 撤("multi-contract")).toMatchObject({ 码: 0, 动了: true });
    expect(await 行("multi-contract")).toBeNull();
  });

  it("脚本开过之后又有人改过：不撤", async () => {
    await 开("multi-contract");
    await new Promise((r) => setTimeout(r, 5));
    await 写能力开关("multi-contract", false);
    await 写能力开关("multi-contract", true);
    expect(await 撤("multi-contract")).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("multi-contract")).toBe("true");
  });

  it("不是这个脚本开的：不撤", async () => {
    await 写能力开关("multi-contract", true);
    expect(await 撤("multi-contract")).toMatchObject({ 码: 2, 动了: false });
    expect(await 行("multi-contract")).toBe("true");
  });

  it("财务确认还开着：不许先撤去勾选；只撤财务确认，别的不动", async () => {
    await 开("invoice-by-amount");
    await 开("finance-proof");
    expect(await 撤("invoice-by-amount")).toMatchObject({ 码: 2, 动了: false });
    expect(await 撤("finance-proof")).toMatchObject({ 码: 0, 动了: true });
    expect(await 行("invoice-by-amount")).toBe("true");
    expect(await 撤("invoice-by-amount")).toMatchObject({ 码: 0, 动了: true });
    expect(await 行("invoice-by-amount")).toBeNull();
  });
});

describe("探汇率与现状", () => {
  const 固定现在 = 第几天(0, 12 * 60);
  const 回 = (日: string) => (async () => new Response(JSON.stringify({ head: { rep_code: "200" }, data: { searchlist: ["USD/CNY"] }, records: [{ date: 日, values: ["7.1"] }] }))) as unknown as typeof fetch;
  it("取到：只回成功和耗时，不写汇率缓存表", async () => {
    const 日 = 前一天(固定现在);
    const r = await 探汇率("USD", 日, { fetchImpl: 回(日) });
    expect(r.成).toBe(true);
    expect(Object.keys(r).sort()).toEqual(["成", "毫秒"].sort());
    expect(await prisma.entFxRate.count()).toBe(0);
  });
  it("取不到：说原因，不抛", async () => {
    const r = await 探汇率("USD", 前一天(固定现在), { fetchImpl: (async () => { throw new Error("编造断网"); }) as unknown as typeof fetch });
    expect(r).toMatchObject({ 成: false, 原因: "network" });
  });
  it("前一天按北京日算", () => {
    expect(前一天(第几天(0, 15 * 60 + 59))).toBe(北京日(第几天(-1)));
    expect(前一天(第几天(0, 16 * 60 + 1))).toBe(北京日(第几天(0)));
  });
  it("看现状：只数不写", async () => {
    await 造项目({ invoiced: true, otherFee: 50 });
    expect((await 看现状()).数).toMatchObject({ 勾过没填金额: 1, 填过其他费用: 1 });
    expect(await 日志数()).toBe(0);
  });
});

describe("另起进程真跑", () => {
  const 跑 = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["scripts/ent-money-switches.ts", ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CRM_ENTERPRISE: "1", ...env } });
  it("参数不对 / 没写库都不写；写完后正在跑的进程在缓存时限内读到，撤回也一样", async () => {
    expect(跑(["on", "multi-contract", "payment-fx"]).status).toBe(2);
    expect(跑(["on", "finance-mgmt"]).status).toBe(2);
    const 看 = 跑(["on", "multi-contract", "--已备份", "bk"]);
    expect(看.status, 看.stderr).toBe(0);
    expect(await 行("multi-contract")).toBeNull();

    多合同开着(); // 本进程先把旧值载进缓存
    const 写 = 跑(["on", "multi-contract", "--已备份", "bk"], { CONFIRM: "yes" });
    expect(写.status, 写.stdout + 写.stderr).toBe(0);
    await vi.waitFor(() => expect(多合同开着()).toBe(true), { timeout: 兜底毫秒 * 2 + 1000, interval: 100 });
    const 撤 = 跑(["revert", "multi-contract", "--已备份", "bk"], { CONFIRM: "yes" });
    expect(撤.status, 撤.stdout + 撤.stderr).toBe(0);
    await vi.waitFor(() => expect(多合同开着()).toBe(false), { timeout: 兜底毫秒 * 2 + 1000, interval: 100 });
    expect(await 行("multi-contract")).toBeNull();
  }, 90_000);
});
