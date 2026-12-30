/** 项目页「这单到哪了」一行五点（T-1078）。数据都是编的；时间用注入的固定毫秒数 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 读发货进度 } from "@/packs/finance/lib/board/ship-steps";
import { 改发货申请, 只存货 } from "@/packs/finance/lib/board/shipment-db";
import ShipSteps from "@/packs/finance/ui/projects/id/finance/ShipSteps";
import type { SessionUser } from "@/lib/auth";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** 第 n 天的北京 10:46；第 0 天是周一，4 是周五，7 是下周一 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);

let 销售: SessionUser, 协作: SessionUser, 项目id: string;
const 造人 = async (key: string, role: string, bizRole: string): Promise<SessionUser> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director");
  销售 = await 造人("s1", "SALES", "sales"); 协作 = await 造人("s2", "SALES", "channel_ops");
  await setSetting("business", { projectMode: true });
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 1000, contractCurrency: "CNY", members: { create: { userId: 协作.id, inviteStatus: "JOINED", invitedById: 销售.id } } } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 单 = (data: Record<string, unknown> = {}, seq = 1) => prisma.entShipment.create({ data: { projectId: 项目id, seq, status: "待备货", createdAt: 第(0), ...data } });
const 读 = (n = 0, me = 销售) => 读发货进度(me, 项目id, 第(n));
const 画 = async (n = 0, me = 销售) => { const d = await 读(n, me); return d ? renderToStaticMarkup(createElement(ShipSteps, { projectId: 项目id, 数据: d })) : ""; };

describe("每个状态当前点", () => {
  const 提 = { requestedAt: 第(0) }, 备 = { readyAt: 第(0) }, 放 = { verdict: "同意", verdictAt: 第(0) };
  const 表: [string, Record<string, unknown>, boolean[], number | null, string][] = [
    ["待备货", {}, [false, false, false, false, false], 0, "等生产"],
    ["已备好", 备, [true, false, false, false, false], 1, "等负责人"],
    ["待放行", { ...备, ...提 }, [true, true, false, false, false], 2, "等财务"],
    ["已放行", { ...备, ...提, ...放 }, [true, true, true, false, false], 3, "等发运"],
    ["已安排", { ...备, ...提, ...放 }, [true, true, true, false, false], 3, "等发运"],
    ["已发货", { ...备, ...提, ...放, shippedAt: 第(0) }, [true, true, true, true, false], 4, "等签收"],
    ["已签收", { ...备, ...提, ...放, shippedAt: 第(0), signedAt: 第(0) }, [true, true, true, true, true], null, ""],
  ];
  it.each(表)("%s", async (status, data, 亮, 当前, 谁) => {
    await 单({ status, ...data });
    expect(await 读()).toMatchObject({ 亮, 当前, 话: 谁 ? `${谁} · 刚到` : "", 批: null, 没同意: false });
    const html = await 画();
    for (const 名 of ["备好", "要发货", "财务放行", "发运", "签收"]) expect(html).toContain(名);
    if (谁) expect(html).toContain(谁);
  });
  it("先提后备好：要发货那点先亮，还在等生产", async () => {
    await 单({ requestedAt: 第(0) });
    expect(await 读(2)).toMatchObject({ 亮: [false, true, false, false, false], 当前: 0, 话: "等生产 · 2 天" });
  });
  it("先备好后提：从提的那天起等财务；先提后备好：从备好那天起", async () => {
    const x = await 单({ status: "待放行", readyAt: 第(0), requestedAt: 第(2) });
    expect(await 读(3)).toMatchObject({ 话: "等财务 · 1 天" });
    await prisma.entShipment.update({ where: { id: x.id }, data: { readyAt: 第(2), requestedAt: 第(0) } });
    expect(await 读(3)).toMatchObject({ 话: "等财务 · 1 天" });
  });
  it("撤回过放行的回到已备好：旧放行时间不点亮，从撤回那天起算", async () => {
    await 单({ status: "已备好", readyAt: 第(0), requestedAt: 第(0), verdictAt: 第(0), withdrawnAt: 第(2) });
    expect(await 读(3)).toMatchObject({ 亮: [true, false, false, false, false], 当前: 1, 话: "等负责人 · 1 天" });
  });
});

describe("等几天", () => {
  it("跨周末：周五到下周一算 1 天，周日还是刚到", async () => {
    await 单({ status: "待放行", readyAt: 第(4), requestedAt: 第(4) });
    expect(await 读(6)).toMatchObject({ 话: "等财务 · 刚到" });
    expect(await 读(7)).toMatchObject({ 话: "等财务 · 1 天" });
  });
  it("等 5 个工作日显示 5，不封顶到 2", async () => {
    await 单({ status: "已放行", verdict: "同意", verdictAt: 第(0), requestedAt: 第(-9) });
    expect(北京日(第(7))).not.toBe(北京日(第(0)));
    expect(await 读(7)).toMatchObject({ 话: "等发运 · 5 天" });
  });
});

describe("不同意", () => {
  beforeEach(() => 单({ status: "不同意", readyAt: 第(0), requestedAt: 第(0), verdict: "不同意", verdictAt: 第(0), verdictReason: "编造原因甲" }));
  it("看得了金额的：标在放行那点，下面写原因", async () => {
    expect(await 读()).toMatchObject({ 当前: 2, 没同意: true, 话: "财务没同意", 原因: "编造原因甲" });
    const html = await 画();
    expect(html).toContain("财务没同意");
    expect(html).toContain("编造原因甲");
  });
  it("看不了金额的：只写没同意，原因一个字不下发", async () => {
    expect(await 读(0, 协作)).toMatchObject({ 没同意: true, 原因: null });
    const html = await 画(0, 协作);
    expect(html).toContain("财务没同意");
    expect(html).not.toContain("编造原因甲");
    expect(html).not.toContain("ship-steps-why");
  });
});

describe("不画与只写一句", () => {
  it("没有发货单、只有已取消的：不画；签收过一批、后一批取消的画签收那批", async () => {
    expect(await 读()).toBeNull();
    await 单({ status: "已取消" }, 1);
    expect(await 读()).toBeNull();
    await 单({ status: "已签收" }, 2);
    await 单({ status: "已取消" }, 3);
    expect(await 读()).toMatchObject({ 批: 2 });
  });
  it("开关关着不画", async () => {
    await 单();
    await 开(false);
    expect(await 读()).toBeNull();
  });
  it("打不开这个项目的人拿不到，历史补录也不给", async () => {
    const 外人 = await 造人("s3", "SALES", "sales");
    忘掉企业版范围();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true } });
    expect(await 读(0, 外人)).toBeNull();
  });
  it("历史补录只写四个字", async () => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true } });
    const html = await 画();
    expect(html).toContain("历史补录");
    expect(html).not.toContain("财务放行");
  });
  it("标过补录以后建的单：一直画五点，签收后五点全亮；只剩取消的、标记前的单仍写历史补录", async () => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true, preShippedAt: 第(1) } });
    await 单({ status: "已签收" }, 1);
    expect(await 读()).toEqual({ 补录: true });
    const x = await 单({ status: "待放行", createdAt: 第(2), readyAt: 第(2), requestedAt: 第(2) }, 2);
    expect(await 读(2)).toMatchObject({ 当前: 2, 话: "等财务 · 刚到", 批: 2 });
    await prisma.entShipment.update({ where: { id: x.id }, data: { status: "已签收" } });
    await 单({ status: "已取消", createdAt: 第(3) }, 3);
    expect(await 读(3)).toMatchObject({ 亮: [true, true, true, true, true], 当前: null, 批: 2 });
    await prisma.entShipment.update({ where: { id: x.id }, data: { status: "已取消" } });
    expect(await 读(3)).toEqual({ 补录: true });
  });
  it("第几批和发货卡同一个数：按单号，取消掉的也占号；第 1 批不写", async () => {
    await 单({ status: "已签收" }, 1);
    await 单({ status: "已取消" }, 2);
    await 单({ status: "已备好", readyAt: 第(0) }, 3);
    expect(await 读()).toMatchObject({ 批: 3, 当前: 1 });
    expect(await 画()).toContain("第 3 批");
  });
});

describe("退回重备后等生产几天（走真的动作）", () => {
  const 收 = { method: "叫车", address: "编造地址", receiverName: "编造人", receiverPhone: "13800000002" };
  const 提过 = { ...收, content: "甲货 1 台", requestedAt: 第(0) };
  it("改货退回重备：从退回那天起算，不从当初提单算", async () => {
    const x = await 单({ ...提过, status: "待放行", readyAt: 第(0) });
    expect(await 改发货申请(销售, x.id, { ...收, content: "乙货 2 台" }, 第(7))).toMatchObject({ ok: true });
    expect(await 读(7)).toMatchObject({ 当前: 0, 话: "等生产 · 刚到" });
    expect(await 读(8)).toMatchObject({ 话: "等生产 · 1 天" });
    expect(await 读(8, 协作)).toMatchObject({ 话: "等生产 · 1 天" });
  });
  it("没改货、只改地址：仍从提单算", async () => {
    const x = await 单(提过);
    expect(await 读(2)).toMatchObject({ 话: "等生产 · 2 天" });
    expect(await 改发货申请(销售, x.id, { ...收, content: "甲货 1 台", address: "编造地址二" }, 第(7))).toMatchObject({ ok: true });
    expect(await 读(7)).toMatchObject({ 话: "等生产 · 5 天" });
  });
  it("只存货时改了已备好的货：退回重备，从那天起算", async () => {
    await 单({ status: "已备好", content: "甲货 1 台", readyAt: 第(0) });
    expect(await 只存货(销售, 项目id, { content: "乙货 2 台" }, 第(7))).toMatchObject({ ok: true });
    expect(await 读(8)).toMatchObject({ 当前: 0, 话: "等生产 · 1 天" });
  });
  it("系统建的已备好空单：头一回存货退回待备货，从存货那天起算", async () => {
    await 单({ status: "已备好" });
    expect(await 只存货(销售, 项目id, { content: "甲货 1 台" }, 第(7))).toMatchObject({ ok: true });
    expect(await 读(7)).toMatchObject({ 当前: 0, 话: "等生产 · 刚到" });
  });
  it("已备好、没记备好时间的：从建单算，单子存过一次不清零", async () => {
    await 单({ status: "已备好", updatedAt: 第(5) });
    expect(await 读(7)).toMatchObject({ 当前: 1, 话: "等负责人 · 5 天" });
  });
});
