/**
 * 金额四个开关的写入脚本（T-0485；scripts/ent-money-switches.ts、ent-money-switches-core.ts）：
 *   默认只看不写；一次一个；前置（财务管理、勾过没填金额的单、取汇率、去勾选先于财务确认）不满足就停、一行不写；
 *   写后读回 + 留痕；重复写不动；撤回到原来的样子（没有键就删掉）；写过之后又被人改过的不撤；日志没记上就还原；
 *   另起一个进程真跑脚本，正在运行的进程几秒内读到新值。
 * 数据全是编的；不连外网（取汇率从参数注入），不依赖今天是哪天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 兜底毫秒 } from "@/lib/capability-store";
import { 多合同开着 } from "@/lib/project/contracts-switch";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 开票按金额开着 } from "@/lib/project/invoice-by-amount-switch";
import { 凭证开着 } from "@/lib/project/proof-switch";
import { 打开开关, 撤回开关, 看现状, 探汇率, 前一天, type 开关名 } from "../scripts/ent-money-switches-core";

const ROOT = path.resolve(__dirname, "..");
const 键 = (k: 开关名) => `enterprise.cap.${k}`;
const 行 = async (k: 开关名) => (await prisma.setting.findUnique({ where: { key: 键(k) } }))?.value ?? null;
const 日志数 = () => prisma.auditLog.count();
const 参 = { 写: true, 依据: "E-1508 第 09 条", 已备份: "bk-编造", 探: async () => ({ 成: true, 毫秒: 1 }) };
const 开 = (k: 开关名, 额外: Partial<Parameters<typeof 打开开关>[1]> = {}) => 打开开关(k, { ...参, ...额外 });
const 撤 = (k: 开关名, 额外: Partial<Parameters<typeof 撤回开关>[1]> = {}) => 撤回开关(k, { 写: true, 已备份: "bk-编造2", ...额外 });
const 造项目 = async (extra: Record<string, unknown>) => {
  const u = await prisma.user.create({ data: { email: "s1@x", name: "测试销售甲", title: "", role: "SALES", password: "x" } });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: u.id } });
  return prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", currency: "CNY", ...extra } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 写能力开关("finance-mgmt", true);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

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
    vi.spyOn(prisma.auditLog, "create").mockRejectedValue(new Error("编造的写日志失败"));
    expect(await 开("multi-contract")).toMatchObject({ 码: 1 });
    expect(await 行("multi-contract")).toBeNull();
    expect(多合同开着()).toBe(false);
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
  const 回 = (日: string) => (async () => new Response(JSON.stringify({ head: { rep_code: "200" }, data: { searchlist: ["USD/CNY"] }, records: [{ date: 日, values: ["7.1"] }] }))) as unknown as typeof fetch;
  it("取到：只回成功和耗时，不写汇率缓存表", async () => {
    const 日 = 前一天(new Date());
    const r = await 探汇率("USD", 日, { fetchImpl: 回(日) });
    expect(r.成).toBe(true);
    expect(Object.keys(r).sort()).toEqual(["成", "毫秒"].sort());
    expect(await prisma.entFxRate.count()).toBe(0);
  });
  it("取不到：说原因，不抛", async () => {
    const r = await 探汇率("USD", 前一天(new Date()), { fetchImpl: (async () => { throw new Error("编造断网"); }) as unknown as typeof fetch });
    expect(r).toMatchObject({ 成: false, 原因: "network" });
  });
  it("前一天按北京日算", () => {
    expect(前一天(new Date(Date.UTC(2099, 0, 1, 15, 59)))).toBe("2098-12-31");
    expect(前一天(new Date(Date.UTC(2099, 0, 1, 16, 1)))).toBe("2099-01-01");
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
