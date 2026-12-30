/**
 * E-797 第 3 条（M-提成-01）：订单没底价、进订单时没有负责人（待分配 / 公海）或负责人已停用 → 当时不发提醒；
 * 之后分到在职的人，补发一次。每个项目最多一次：去重键按项目，换负责人、再进订单、再分一遍都不重发。
 * 各写负责人的入口：转项目（转让 / 离职交接）、带走公海项目（客户领出公海带项目）、领取公海项目、导入改负责人、回收站恢复跟客户。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 补底价键, 分到人补底价提醒 } from "@/packs/finance/lib/commission-db";
import { 转项目, 带走公海项目 } from "@/lib/carry-over-db";
import { 领取公海项目 } from "@/lib/project/db";
import { 改项目, 读项目 } from "@/lib/enterprise-import/project-target";
import { 补内贸线 } from "./helpers/seed-line";

let 乙: string, 丙: string, 丁: string, 客户: string;
let 序 = 0;
const 建人 = async (email: string, 补: Record<string, unknown> = {}) => (await raw.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", ...补 } })).id;
const 订单项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `订单${++序}`, customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "订单", node: "生产备货", ...补 } })).id;
const 提醒们 = (id: string) => raw.entNotice.findMany({ where: { dedupeKey: 补底价键(id) } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = await 建人("yi");
  丙 = await 建人("bing");
  丁 = await 建人("ding");
  for (const u of [乙, 丙, 丁]) await raw.entMember.create({ data: { userId: u, bizRole: "sales" } });
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
  await 补内贸线();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("待分配占位的订单：分到人补发一次，换负责人不重发", () => {
  it("转项目：占位（待分配）→ 分给丙：1 条发给丙、用补发那句；再转给丁：还是 1 条", async () => {
    const id = await 订单项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    expect(await 提醒们(id)).toHaveLength(0);
    await raw.$transaction((tx) => 转项目(tx, { id }, 丙, 乙));
    const 们 = await 提醒们(id);
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: 丙, link: `/projects/${id}?card=project-commission-fold#project-commission-fold`, feishuStatus: "没推" });
    expect(们[0].title).toContain("还没填底价，请补上");
    expect(们[0].title).not.toContain("已进订单");
    await raw.$transaction((tx) => 转项目(tx, { id }, 丁, 丙));
    expect(await 提醒们(id)).toHaveLength(1);
    expect((await 提醒们(id))[0].userId).toBe(丙);
  });

  it("再进订单也不重发：退回商机、再回订单后调同一入口，仍是 1 条", async () => {
    const id = await 订单项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    await raw.$transaction((tx) => 转项目(tx, { id }, 丙, 乙));
    await raw.project.update({ where: { id }, data: { phase: "商机", node: "方案报价" } });
    await raw.project.update({ where: { id }, data: { phase: "订单", node: "生产备货" } });
    await raw.$transaction((tx) => 转项目(tx, { id }, 丁, 丙));
    expect(await 提醒们(id)).toHaveLength(1);
  });

  it("负责人已停用的订单：转给在职的人补发 1 次；已填底价的、不在订单的不发", async () => {
    const 停 = await 建人("off", { active: false });
    const 停用的 = await 订单项目({ ownerId: 停 });
    const 有底价 = await 订单项目({ ownerId: 停 });
    await raw.entCommission.create({ data: { projectId: 有底价, basePrice: 100 } });
    const 商机 = await 订单项目({ ownerId: 停, phase: "商机", node: "方案报价" });
    await raw.$transaction((tx) => 转项目(tx, { id: { in: [停用的, 有底价, 商机] } }, 丙, 乙));
    expect(await 提醒们(停用的)).toHaveLength(1);
    expect(await 提醒们(有底价)).toHaveLength(0);
    expect(await 提醒们(商机)).toHaveLength(0);
  });

  it("分给停用的人不发（提醒补底价 自己判）；之后分给在职的才发", async () => {
    const 停 = await 建人("off2", { active: false });
    const id = await 订单项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    await raw.$transaction((tx) => 转项目(tx, { id }, 停, 乙));
    expect(await 提醒们(id)).toHaveLength(0);
    await raw.$transaction((tx) => 转项目(tx, { id }, 丙, 停));
    expect(await 提醒们(id)).toHaveLength(1);
  });
});

describe("进订单时已发过的：分到人、换负责人都不再发", () => {
  it("进订单时有负责人已发 1 条；转给别人仍是 1 条（发给原负责人那条）", async () => {
    const id = await 订单项目();
    await raw.$transaction((tx) => 分到人补底价提醒(tx, [id])); // 等同进订单时没发过的补一次
    expect(await 提醒们(id)).toHaveLength(1);
    await raw.$transaction((tx) => 转项目(tx, { id }, 丙, 乙));
    await raw.$transaction((tx) => 分到人补底价提醒(tx, [id]));
    expect(await 提醒们(id)).toHaveLength(1);
    expect((await 提醒们(id))[0].userId).toBe(乙);
  });
});

describe("公海里的订单项目：被领 / 被带走时补发一次", () => {
  it("领取公海项目：领到的人收 1 条；放回再被别人领，不重发", async () => {
    const id = await 订单项目({ ownerId: "", pooledAt: new Date("2026-12-01T00:00:00Z") });
    const r = await 领取公海项目({ id: 丙, role: "SALES" } as never, id);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const 们 = await 提醒们(id);
    expect(们).toHaveLength(1);
    expect(们[0].userId).toBe(丙);
    await raw.project.update({ where: { id }, data: { ownerId: "", pooledAt: new Date() } });
    const r2 = await 领取公海项目({ id: 丁, role: "SALES" } as never, id);
    expect(r2, JSON.stringify(r2)).toMatchObject({ ok: true });
    expect(await 提醒们(id)).toHaveLength(1);
  });

  it("带走公海项目（客户整包领出，项目一起归新负责人）：1 条发给新负责人", async () => {
    const id = await 订单项目({ ownerId: "", pooledAt: new Date("2026-12-01T00:00:00Z") });
    await raw.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 丙 } });
    await raw.$transaction((tx) => 带走公海项目(tx, [客户], 丙, 丙));
    const 们 = await 提醒们(id);
    expect(们).toHaveLength(1);
    expect(们[0].userId).toBe(丙);
  });
});

describe("导入改负责人", () => {
  it("导入把待分配的订单项目分给丙：补发 1 条；再导入改成丁不重发", async () => {
    const id = await 订单项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    const 改 = async (谁: string) => prisma.$transaction(async (tx) => 改项目(tx, id, { ownerId: 谁 }, (await 读项目(tx, id))!, "2026-12-03T03:00:00.000Z", 乙));
    await 改(丙);
    expect(await 提醒们(id)).toHaveLength(1);
    expect((await 提醒们(id))[0].userId).toBe(丙);
    await 改(丁);
    expect(await 提醒们(id)).toHaveLength(1);
  });
});
