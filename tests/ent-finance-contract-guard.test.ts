/** 改合同堵旁路（T-1056）：签订合同完成后改金额只能走「发起变更」；总开关关着照旧。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 建合同, 改合同, 作废合同 } from "@/lib/project/contracts-db";
import { 改项目 } from "@/lib/flows/edit-project";
import { 核对改项目钱 } from "@/packs/finance/lib/recon-steps";
import { 比对核对表, 读核对表 } from "@/packs/finance/lib/recon-import";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 写xlsx } from "@/lib/xlsx-write";
import { 要走改合同话, AI改合同提示 } from "@/packs/finance/lib/board/change-guard";
import { 造核对数据, 填表, 北京, type 人, type 填 } from "./helpers/recon-seed";

const 原开票财务 = [...开票列表财务];
let 管: 人, 财务: 人, 销售: 人;
const 板块 = async (开: boolean) => { await 写能力开关("finance-board", 开); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); 忘掉企业版范围(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  ({ 管, 财务, 销售 } = await 造核对数据());
  开票列表财务.add(财务.id);
  忘掉企业版范围();
});
afterEach(async () => { await 板块(false); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

const 以 = <T,>(u: 人, fn: () => Promise<T>) => 以谁的身份(u.id, fn);
const 拦 = { ok: false, error: 要走改合同话 };
const 主 = (amount: number, contractNo: string | null = "HT-1") => ({ kind: "主合同", amount, currency: "CNY", contractNo });
const 入口: [string, () => Promise<unknown>][] = [
  ["建合同：已签完再加一份", () => 以(销售, () => 建合同(销售, "o-jia", { kind: "补充协议", amount: 50, currency: "CNY" }))],
  ["建合同：和项目上那格不同", () => 以(销售, () => 建合同(销售, "o-bing", 主(600)))],
  ["改合同：改金额", () => 以(销售, () => 改合同(销售, "k-1", 主(1100)))],
  ["作废合同", () => 以(销售, () => 作废合同(销售, "k-2"))],
  ["改项目：改合同金额", () => 以(销售, () => 改项目(销售, "o-bing", { contractAmount: 550 }))],
  ["改项目：改合同币种", () => 以(销售, () => 改项目(销售, "o-bing", { contractCurrency: "USD" }))],
  ["核对改项目钱", () => 以(财务, () => 核对改项目钱(财务, "o-bing", { contractAmount: 550 }))],
];
const 合同样 = async () => JSON.stringify([await prisma.entProjectContract.findMany({ orderBy: { id: "asc" }, select: { amount: true, status: true, currency: true } }), await prisma.project.findUnique({ where: { id: "o-bing" }, select: { contractAmount: true, contractCurrency: true } })]);

describe("堵旁路", () => {
  it.each(入口)("开着拦，什么都不写：%s", async (_名, 做) => {
    await 板块(true);
    const 前 = await 合同样();
    expect(await 做()).toEqual(拦);
    expect(await 合同样()).toBe(前);
  });
  it.each(入口)("关着照旧：%s", async (_名, 做) => {
    await 板块(false);
    expect(await 做()).toMatchObject({ ok: true });
  });
  it("开着：金额没变的编辑照旧", async () => {
    await 板块(true);
    expect(await 以(销售, () => 改合同(销售, "k-1", 主(1000, "HT-新")))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 建合同(销售, "o-bing", 主(500)))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目(销售, "o-bing", { name: "编造新名", contractAmount: 500 }))).toMatchObject({ ok: true });
  });
  it("开着：签订合同完成前照旧直接改", async () => {
    await 板块(true);
    await prisma.project.updateMany({ where: { id: { in: ["o-jia", "o-bing"] } }, data: { phase: "商机", node: "签订合同" } });
    expect(await 以(销售, () => 改合同(销售, "k-1", 主(1100)))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目(销售, "o-bing", { contractAmount: 550 }))).toMatchObject({ ok: true });
  });
});

describe("0 元单补合同被拦（T-1409）", () => {
  const 归零 = async () => {
    await prisma.entProjectContract.deleteMany({ where: { projectId: "o-bing" } });
    await prisma.project.update({ where: { id: "o-bing" }, data: { contractAmount: 0 } });
  };
  it("财务补：指给项目负责人或系统管理员，不指发起变更，什么都不写", async () => {
    await 板块(true); await 归零();
    const 前 = await 合同样();
    expect(await 以(财务, () => 建合同(财务, "o-bing", 主(600)))).toEqual({ ok: false, error: "这一单原来是 0，请项目负责人或系统管理员补录" });
    expect(await 合同样()).toBe(前);
  });
  it("金额大于 0 的单，财务补仍指发起变更", async () => {
    await 板块(true);
    expect(await 以(财务, () => 建合同(财务, "o-bing", 主(600)))).toEqual(拦);
  });
});

describe("核对表预检", () => {
  const 比 = async (改: 填) => {
    const r = await 以(管, () => 导出核对表(管, 北京(30, 9)));
    if (!r.ok) throw new Error(r.error);
    const 表 = 读核对表(填表(写xlsx(r.表们), 改));
    if (!表.ok) throw new Error(表.error);
    const p = await 以(财务, () => 比对核对表(财务, 表, 北京(30, 9)));
    if (!p.ok) throw new Error(p.error);
    return Object.fromEntries(p.格们.map((g) => [`${g.行编号} ${g.字段}`, g.结果 === "要写" ? "要写" : g.因]));
  };
  const 改: 填 = { 主表: { "o-bing": { 合同金额: 550, 居间费: 25 } }, 合同: { "k-1": { 合同金额: 1100, 合同号: "HT-9" } } };
  it("开着：合同金额标要走改合同、不写，别的格照写", async () => {
    await 板块(true);
    expect(await 比(改)).toEqual({ "o-bing 合同金额": 要走改合同话, "o-bing 居间费": "要写", "k-1 合同金额": 要走改合同话, "k-1 合同号": "要写" });
  });
  it("关着照旧", async () => {
    await 板块(false);
    expect(Object.values(await 比(改))).toEqual(["要写", "要写", "要写", "要写"]);
  });
});

describe("首页 AI 提示", () => {
  it("开着加一句", async () => { await 板块(true); expect(AI改合同提示()).toContain("发起变更"); });
  it("关着不加", async () => { await 板块(false); expect(AI改合同提示()).toBe(""); });
});
