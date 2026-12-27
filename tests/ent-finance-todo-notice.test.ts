/** 财务待办进消息（T-1237）：到账、结算、合同变更的消息发给谁、办完变已办、撤了变回来、关着不发。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 撤回变更, 审变更, 传签好件, 先撤结算话, 丢单话, 没开话, 已有在走话, 不能审自己话, 不能审话, 被抢话, 没签完话 } from "@/lib/project/finance-board/contract-change-db";

import { GET as 列 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 项目附件入口 } from "@/app/api/attachments/access";
import { 到账待办, 节点财务待办, 结算对一下 } from "@/lib/project/finance-board/todo-notice";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 改项目, 读项目 } from "@/lib/enterprise-import/project-target";
import { 终止进程, 改节点, 异常类别字典 } from "@/lib/project/db";
import { 删回款 } from "@/lib/project/payment-db";
import { 默认异常类别id } from "@/lib/project/db";
import { 平台到账待办 } from "@/lib/project/finance-board/todo-notice";
import { 认待办目标, 说办不了 } from "@/lib/project/finance-board/todo-target";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 旁人: 人, 项目id = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
const 发起 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", amount, currency: "CNY", reason: "客户加量" }));
const 现额 = async () => (await prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } })).map((c) => c.amount);
const 成 = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r as T & { ok: true; id: string; status: string }; };
let 合同id = "";
const 改 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户加量" }));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin"); 旁人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 业务的「现在」连同进程时钟一起固定（beforeEach 里设） */
const 现在 = new Date("2000-03-07T02:00:00Z");
const 铃 = async (头: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: 头 } } });
const 况 = async (头: string) => { const 行 = await 铃(头); return Object.values(await 消息现况们(财务, 行)).map((x) => x.态); };
const 记款 = async () => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 10, userId: 销售.id } })).id;
const 结清 = async (操作: string) => {
  await prisma.project.update({ where: { id: 项目id }, data: { result: "交付结清", closedAt: new Date(现在.getTime() + 1000) } });
  await prisma.$transaction((tx) => 节点财务待办(tx, 项目id, { result: null }, { result: "交付结清" }, 操作));
};

describe("财务待办进消息", () => {
  beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(现在); await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", true); 清能力缓存(); await 载入能力开关(); await 记启用时间(); });
  it("到账：发给财务、只站内、不重复；确认后已办并标已读", async () => {
    const id = await 记款();
    await 到账待办(销售.id, id); await 到账待办(销售.id, id);
    const 行 = await 铃("pay-confirm:");
    expect(行.map((r) => [r.userId, r.readAt])).toEqual([[财务.id, null]]);
    expect(await 况("pay-confirm:")).toEqual(["要办"]);
    await prisma.entProjectPayment.update({ where: { id }, data: { confirmedAt: 现在 } });
    await 到账待办(财务.id, id);
    expect(await 况("pay-confirm:")).toEqual(["已办"]);
    expect((await 铃("pay-confirm:"))[0].readAt).not.toBeNull();
  });
  it("结算：结清发给财务；确认已办，撤销确认变回来；自己结清的不收", async () => {
    await 结清(销售.id);
    expect((await 铃("settle-todo:")).map((r) => r.userId)).toEqual([财务.id]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    await 结算对一下(项目id);
    expect(await 况("settle-todo:")).toEqual(["已办"]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "待确认" } });
    await 结算对一下(项目id);
    expect((await 铃("settle-todo:"))[0].readAt).toBeNull();
    expect(await 况("settle-todo:")).toEqual(["要办"]);
    await prisma.entNotice.deleteMany(); await 结清(财务.id);
    expect((await 铃("settle-todo:")).filter((r) => r.userId === 财务.id)).toEqual([]);
  });
  it("结清改回进行中：结算那条标已读", async () => {
    await 结清(销售.id);
    expect((await 铃("settle-todo:"))[0].readAt).toBeNull();
    await prisma.$transaction((tx) => 节点财务待办(tx, 项目id, { result: "交付结清" }, { result: null }, 销售.id));
    expect((await 铃("settle-todo:"))[0].readAt).not.toBeNull();
  });
  it("合同变更：等审要办；财务同意后已办并标已读", async () => {
    const r = 成(await 改(销售, 120));
    expect(await 况(`contract-change:${r.id}:`)).toEqual(["要办"]);
    成(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" })));
    const 行 = (await 铃(`contract-change:${r.id}:待审:`)).filter((x) => x.userId === 财务.id);
    expect(行[0].readAt).not.toBeNull();
    expect(await 况(`contract-change:${r.id}:待审:`)).toEqual(["已办"]);
  });
  it("导入批量改成结清：一条都不发", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { node: "尾款结算" } });
    await prisma.$transaction(async (tx) => 改项目(tx, 项目id, { stage: "尾款结算", status: "交付结清", closedAt: new Date(现在.getTime() + 1000).toISOString() }, (await 读项目(tx, 项目id))!, new Date().toISOString(), 销售.id));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).result).toBe("交付结清");
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "settle-todo:" } } })).toBe(0);
  });
  it("页面上取消：发给财务；改回进行中标已读", async () => {
    await 异常类别字典();
    const 终 = await 以(销售, () => 终止进程(销售, 项目id, { categoryId: 默认异常类别id["纠纷取消"], 备注: "编造原因" }));
    expect(终.ok ? "" : 终.error).toBe("");
    expect((await 铃("cancel-todo:")).map((r) => [r.userId, r.readAt])).toEqual([[财务.id, null]]);
    expect(认待办目标(await 以(财务, () => 读财务待办(财务)), `取消:${项目id}`)).toMatchObject({ 在: true });
    expect(await 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true });
    expect((await 铃("cancel-todo:"))[0].readAt).not.toBeNull();
    expect(认待办目标(await 以(财务, () => 读财务待办(财务)), `取消:${项目id}`)).toMatchObject({ 在: false });
  });
  it("平台到账：发给财务、提交人不收；确认后已办并标已读", async () => {
    const 批 = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", createdById: 销售.id } });
    const id = (await prisma.entPlatformReceipt.create({ data: { settleId: 批.id, amount: 10, currency: "CNY", paidAt: 现在, createdById: 销售.id } })).id;
    await 平台到账待办(财务.id, id);
    expect(await 铃("plat-pay:")).toEqual([]);
    await 平台到账待办(销售.id, id);
    expect((await 铃("plat-pay:")).map((r) => r.userId)).toEqual([财务.id]);
    expect(await 况("plat-pay:")).toEqual(["要办"]);
    await prisma.entPlatformReceipt.update({ where: { id }, data: { confirmedAt: 现在 } });
    await 平台到账待办(财务.id, id);
    expect(await 况("plat-pay:")).toEqual(["已办"]);
    expect((await 铃("plat-pay:"))[0].readAt).not.toBeNull();
  });
  it("删回款：到账那条标已读", async () => {
    const id = await 记款();
    await 到账待办(销售.id, id);
    expect(await 以(销售, () => 删回款(销售, id))).toMatchObject({ ok: true });
    expect((await 铃("pay-confirm:"))[0].readAt).not.toBeNull();
  });
  it("板块关着：一条都不发", async () => {
    await 开(false);
    await 到账待办(销售.id, await 记款()); await 结清(销售.id);
    expect(await prisma.entNotice.count()).toBe(0);
  });
  it("合同变更：财务自己发起的不收，另一位财务收", async () => {
    const 财二 = await 造人("fin2", "SALES", "admin");
    开票列表财务.add(财二.id); await setSetting(可标已开票键, [财务.id, 财二.id]); invalidateSettingsCache();
    成(await 改(财务, 120));
    expect((await 铃("contract-change:")).map((r) => r.userId)).toEqual([财二.id]);
    开票列表财务.delete(财二.id);
  });
  it("点开找不到：办完、找不到、回收站、转异常、不用办分开说；看不到的人一律同一句", async () => {
    const 问 = (u: 人, todo: string) => 以(u, async () => 说办不了(u, await 读财务待办(u), todo));
    const 找不到 = { 话: "找不到这一条，可能已删除或您看不到" };
    const id = await 记款();
    await prisma.entProjectPayment.update({ where: { id }, data: { confirmedAt: 现在 } });
    expect(await 问(财务, `到账:${id}`)).toEqual({ 话: "这一条已经办完" });
    expect(await 问(财务, "到账:meiyou")).toEqual(找不到);
    expect(await 问(财务, "乱写:meiyou")).toEqual(找不到);
    expect(await 问(旁人, `到账:${id}`)).toEqual(找不到);
    expect(await 问(旁人, "到账:meiyou")).toEqual(找不到);
    const 撤 = 成(await 改(销售, 120));
    成(await 以(销售, () => 撤回变更(销售, 撤.id, "待审")));
    expect(await 问(财务, `合同:${撤.id}`)).toEqual({ 话: "这一条现在不用办了" });
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态" } });
    expect(await 问(财务, `结算:${项目id}`)).toEqual({ 话: "这张单转了异常", 去: `/projects/${项目id}` });
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: 现在 } });
    expect(await 问(财务, `到账:${id}`)).toEqual({ 话: "这个项目在回收站" });
    expect(await 问(旁人, `到账:${id}`)).toEqual(找不到);
  });
  it("是财务但打不开那张单：办完、回收站都只说找不到，不透露单子的状态", async () => {
    // 在财务名单里、业务角色是销售：进得了待办页，看不到别人的单
    const 财窄 = await 造人("fin3", "SALES", "sales");
    开票列表财务.add(财窄.id); await setSetting(可标已开票键, [财务.id, 财窄.id]); invalidateSettingsCache(); 忘掉企业版范围();
    const 问 = (todo: string) => 以(财窄, async () => { const 数据 = await 读财务待办(财窄); expect(数据).not.toBeNull(); return 说办不了(财窄, 数据, todo); });
    const 找不到 = { 话: "找不到这一条，可能已删除或您看不到" };
    const id = await 记款();
    await prisma.entProjectPayment.update({ where: { id }, data: { confirmedAt: 现在 } });
    expect(await 问(`到账:${id}`)).toEqual(找不到);
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: 现在 } });
    expect(await 问(`到账:${id}`)).toEqual(找不到);
    开票列表财务.delete(财窄.id);
  });
});
