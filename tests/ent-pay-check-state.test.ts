import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PayCheckState } from "@/packs/finance/ui/projects/id/PayCheckState";
import { 列回款, 列回款们, type 回款 } from "@/packs/finance/lib/payment-db";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";

const 时 = "固定时刻";
const 笔 = (x: Partial<回款>): 回款 => ({ id: "p", paidAt: 时, currency: "CNY", amount: 1, userId: "u", createdAt: 时, ...x });
const 画 = (x: Partial<回款>, 确认行在 = false) => renderToStaticMarkup(createElement(PayCheckState, { x: 笔(x), 确认行在 }));

describe("回款行的财务确认字", () => {
  it("财务板块关着（不带这一格）一字不多", () => {
    expect(画({})).toBe("");
  });
  it("没确认的写待财务确认", () => {
    expect(画({ 财务看过: false })).toContain("待财务确认");
    expect(画({ 财务看过: false }, true)).toContain("待财务确认");
  });
  it("确认过的写一遍已确认，别处写了就不重复", () => {
    expect(画({ 财务看过: true })).toContain("已确认");
    expect(画({ 财务看过: true }, true)).toBe("");
    expect(画({ 财务看过: true, currency: "USD", fxRate: 7, confirmedAt: 时 })).toBe("");
  });
});

describe("服务端给不给这一格", () => {
  it("财务板块和财务确认都开着才带，关一个就没有", async () => {
    await resetDb();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 拨 = async (k: "finance-mgmt" | "invoice-by-amount" | "finance-proof" | "finance-board", v: boolean) => {
      await 写能力开关(k, v); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    };
    const u = await prisma.user.create({ data: { email: "s@x", name: "测试销售甲", title: "", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13800000001", salesOwnerId: u.id } });
    const p = await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: u.id, creatorId: u.id } });
    await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 1, currency: "CNY", paidAt: new Date(1_900_000_000_000), createdAt: new Date(1_900_000_000_000), userId: u.id } });
    await 记启用时间(new Date(1_800_000_000_000));
    for (const k of ["finance-mgmt", "invoice-by-amount", "finance-board", "finance-proof"] as const) await 拨(k, true);
    expect((await 列回款(p.id))[0].财务看过).toBe(false);
    await 拨("finance-proof", false);
    expect((await 列回款(p.id))[0]).not.toHaveProperty("财务看过");
    await 拨("finance-proof", true);
    await 拨("finance-board", false);
    expect((await 列回款(p.id))[0]).not.toHaveProperty("财务看过");
    await 拨("finance-board", true);
    // 财务启用前录的老回款：没确认的不写，确认过的照旧带
    const 老 = await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 2, currency: "CNY", paidAt: new Date(1_700_000_000_000), createdAt: new Date(1_700_000_000_000), userId: u.id } });
    const 读老 = async () => (await 列回款(p.id)).find((r) => r.id === 老.id)!;
    expect(await 读老()).not.toHaveProperty("财务看过");
    expect((await 列回款们([p.id])).get(p.id)!.find((r) => r.id === 老.id)).not.toHaveProperty("财务看过");
    await prisma.entProjectPayment.update({ where: { id: 老.id }, data: { confirmedAt: new Date(1_900_000_000_000), confirmedById: u.id } });
    expect((await 读老()).财务看过).toBe(true);
    vi.unstubAllEnvs();
  });
});
