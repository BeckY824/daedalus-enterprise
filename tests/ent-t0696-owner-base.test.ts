/**
 * T-0696 补改 + T-0785（Even E-1540 第 3、4、5 条）：底价由项目负责人本人填为主，没填时财务可以补；必须大于 0。
 * 编号对应派单稿「先写会红的用例」1–12。「财务管理」开着，「每人选结算口径」「隐藏结算底价」都没开（c2 现状），除非用例里写明。
 * 数据都是编的；时间一律用注入的固定时钟（基 + 分钟）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 可标已开票键 } from "@/lib/enterprise/org-core";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 填数对不上话 } from "@/lib/project/settle-words";
import { 能补底价 } from "@/packs/finance/lib/settle-view";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 存项目底价, 更正实际提成, 提醒补底价, 补底价键 } from "@/packs/finance/lib/commission-db";
import { 补发补底价提醒 } from "@/packs/finance/lib/commission-baseprice-resend";
import { 改节点 } from "@/lib/project/db";
import { 建项目, 改项目 } from "@/lib/enterprise-import/project-target";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 存项目底价 as 页面存底价 } from "@/packs/finance/ui/projects/commission-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 甲: 人, 乙: 人, 上级: 人, 组员: 人, 财务: 人, 财二: 人, 管: 人;
let 项目id = "", 客户id = "";
const 基 = 1_950_000_000_000;
const 时 = (分: number) => new Date(基 + 分 * 60_000);

const 造人 = async (key: string, name: string, bizRole: string, 补: object = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 库 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
const 改 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });
const 存 = (u: 人, v: number | null, 看?: Parameters<typeof 存项目底价>[4], 分 = 8) => 以(u, () => 存项目底价(u, 项目id, v, 时(分), 看));
const 填 = (u: 人, 补: object = {}, 币 = "CNY", 分 = 1) => 以(u, () => 填结算(u, 项目id, { 结算金额: 110000, 币种: 币, ...补 } as never, 时(分)));
const 确认 = (u: 人, 底价: number | null, 底价币种: string | null = null, 币 = "CNY", 分 = 2) => 以(u, () => 确认结算(u, 项目id, { 结算金额: 110000, 币种: 币, 底价, 底价币种 }, 时(分)));
const 详情 = async (u: 人) => {
  忘掉企业版范围();
  const r = await 以(u, () => 读项目详情(mocks.user as never, 项目id));
  if (r.种 !== "有") throw new Error(`${u.name} 读不到：${r.种}`);
  return r.props.p;
};
const 收件人 = async (id = 项目id) => (await prisma.entNotice.findMany({ where: { dedupeKey: 补底价键(id) } })).map((x) => x.userId).sort();
const 发 = (选?: Parameters<typeof 提醒补底价>[2]) => prisma.$transaction((tx) => 提醒补底价(tx, 项目id, 选));
const 拒了 = { ok: false, error: expect.stringContaining("本人") };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  上级 = await 造人("sm", "测试上级", "sales_mgr");
  甲 = await 造人("jia", "测试甲", "sales", { managerId: 上级.id });
  乙 = await 造人("yi", "测试乙", "sales", { managerId: 上级.id });
  组员 = await 造人("mem", "测试组员", "sales");
  财务 = await 造人("fin", "测试财务", "admin");
  财二 = await 造人("fin2", "测试财二", "admin");
  管 = await 造人("dir", "测试总管理", "director");
  开票列表财务.add(财务.id); 开票列表财务.add(财二.id);
  await setSetting(可标已开票键, [财务.id, 财二.id]);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 方案敲定: ["底价"], 生产备货: ["底价"] }, 生效于: new Date(0).toISOString() } });
  await 写能力开关("finance-mgmt", true);
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 甲.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } })).id;
  await prisma.projectMember.create({ data: { projectId: 项目id, userId: 组员.id, inviteStatus: "JOINED" } });
  忘掉企业版范围();
  await 详情(甲); // 卡点字典第一次读会补写，只读的财务先读会被拦
});
afterEach(() => { vi.unstubAllEnvs(); for (const u of [财务, 财二]) 开票列表财务.delete(u.id); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

describe("谁能填", () => {
  it("1 两个开关没开：订单阶段负责人本人能填（提成卡、头部、补填框都有入口，直接调也成）；上级、组员不行", async () => {
    const p = await 详情(甲);
    expect(p.提成).toMatchObject({ 能填底价: true, 本人填: { 币: "CNY" } });
    expect(p.底价提示).toEqual({ 能填: true, 本人: true });
    expect(p.必填?.底价).toMatchObject({ 能填: true });
    for (const u of [上级, 组员]) {
      expect((await 详情(u)).底价提示?.能填 ?? false, u.name).toBe(false);
      expect(await 存(u, 5000), u.name).toMatchObject({ ok: false });
    }
    const { 币, 看到的 } = p.提成!.本人填!;
    expect(await 以(甲, () => 页面存底价(项目id, 5000, 看到的, null, 币))).toMatchObject({ ok: true, 变了: true });
    expect(await 库()).toMatchObject({ basePrice: 5000, updatedById: 甲.id });
  });

  it("2 本人已填：财务两条路都被拒、库里不动；本人没填：财务能补，补后任一财务、本人都能改", async () => {
    await 存(甲, 5000);
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    expect(await 存(管, 6000)).toMatchObject(拒了);
    expect(await 存(财务, null)).toMatchObject(拒了);
    expect(await 填(财务, { 底价: 6000 })).toMatchObject(拒了);
    expect(await 库()).toMatchObject({ basePrice: 5000, updatedById: 甲.id });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).settleAmount, "整单拒，结算金额也不写").toBeNull();
    expect((await 详情(财务)).结算?.底价).toMatchObject({ 值: 5000, 财务能写: false });
    await prisma.entCommission.deleteMany();
    expect(await 存(财务, 6000)).toMatchObject({ ok: true, 变了: true });
    expect((await 详情(财务)).结算?.底价).toMatchObject({ 值: 6000, 财务能写: true });
    expect(await 存(财二, 6100)).toMatchObject({ ok: true, 变了: true });
    expect(await 填(财务, { 底价: 6200 })).toMatchObject({ ok: true, 变了: true });
    expect(await 存(甲, 6300)).toMatchObject({ ok: true, 变了: true });
    expect(await 存(财务, 6400)).toMatchObject(拒了);
  });

  it("2 续 没记录人的底价当本人填；补的财务移出名单后别的财务不能改；财务兼负责人自己能改、别的财务不能", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 5000, basePriceCurrency: "CNY" } });
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { updatedById: 财二.id } });
    开票列表财务.delete(财二.id);
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    开票列表财务.add(财二.id);
    await 改({ ownerId: 财二.id });
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    expect(await 存(财二, 6000)).toMatchObject({ ok: true, 变了: true });
  });

  it("3 方案敲定：只有本人能补，上级、财务、系统管理员代填都被拒", async () => {
    await 改({ phase: "商机", node: "方案敲定", contractAmount: null, contractCurrency: null });
    for (const u of [上级, 组员, 财务, 管]) expect(await 存(u, 5000), u.name).toMatchObject({ ok: false });
    expect(await 库()).toBeNull();
    expect(await 存(甲, 5000)).toMatchObject({ ok: true, 变了: true });
  });

  it("7 甲填后转给乙：财务改被拒（两条路），甲停用也一样；乙能改，乙改后财务仍不能", async () => {
    await 存(甲, 5000);
    await 改({ ownerId: 乙.id });
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    expect(await 填(财务, { 底价: 6000 })).toMatchObject(拒了);
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    忘掉企业版范围();
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    expect(await 库()).toMatchObject({ basePrice: 5000, updatedById: 甲.id });
    expect(await 存(乙, 7000)).toMatchObject({ ok: true, 变了: true });
    expect(await 存(财务, 6000)).toMatchObject(拒了);
  });

  it("8 本人填 → 确认固定 → 系统管理员更正 → 撤销确认：财务改底价仍被拒", async () => {
    await 存(甲, 5000); await 填(财务);
    expect(await 确认(财务, 5000)).toMatchObject({ ok: true, 固定了提成: true });
    expect(await 以(管, () => 更正实际提成(管, 项目id, 888, "编造原因"))).toMatchObject({ ok: true, 变了: true });
    expect(await 库()).toMatchObject({ fixedTotal: 888, updatedById: 甲.id });
    expect(await 以(管, () => 撤销确认结算(管, 项目id, "编造原因", 时(2).getTime(), 时(3)))).toMatchObject({ ok: true, 退回提成: 1 });
    expect(await 存(财务, 6000)).toMatchObject(拒了);
    expect(await 填(财务, { 底价: 6000 })).toMatchObject(拒了);
    expect((await 库())?.basePrice).toBe(5000);
  });

  it("9 本人已填：财务只改结算金额和币种能存，底价和它的币种不变；同值同币种 = 没变、不改记录人；同值换币种被拒", async () => {
    await 存(甲, 5000);
    expect(await 填(财务, { 底价: 5000 })).toMatchObject({ ok: true });
    expect(await 存(财务, 5000)).toMatchObject({ ok: true, 变了: false });
    expect(await 填(财务, { 底价: 5000 }, "USD")).toMatchObject(拒了);
    expect(await 填(财务, {}, "USD")).toMatchObject({ ok: true, 变了: true });
    expect(await 库()).toMatchObject({ basePrice: 5000, basePriceCurrency: "CNY", updatedById: 甲.id });
    expect(await 存(财务, 5000), "库里要记 USD 了，同值也算改").toMatchObject(拒了);
    const 结算 = (await 详情(财务)).结算!;
    expect(结算.底价).toMatchObject({ 值: 5000, 币种: "CNY", 财务能写: false });
    expect(能补底价({ ...结算, 状态: "已确认" }), "不摆补底价").toBe(false);
    expect(能补底价({ ...结算, 状态: "已确认", 底价: { ...结算.底价!, 财务能写: true } }), "对照").toBe(true);
    // 老行没记币种（= 项目币种）：同值同币种不算改，也不补写记录人
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePriceCurrency: null } });
    expect(await 填(财务, { 底价: 5000, 结算金额: 111000 })).toMatchObject({ ok: true, 变了: true });
    expect(await 库()).toMatchObject({ basePrice: 5000, basePriceCurrency: null, updatedById: 甲.id });
  });

  it("12 旧页面：财务打开后本人先填，财务再存被拒；反过来也拒；两条写入路都一样", async () => {
    const 空的 = { 结算币种: null, 底价: null, 底价币种: null };
    const 填空的 = { 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null };
    await 存(甲, 5000, 空的);
    expect(await 存(财务, 6000, 空的)).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 填(财务, { 底价: 6000, 看到的: 填空的 })).toEqual({ ok: false, error: 填数对不上话 });
    await prisma.entCommission.deleteMany();
    await 存(财务, 6000, 空的);
    expect(await 存(甲, 5000, 空的)).toEqual({ ok: false, error: 填数对不上话 });
    expect((await 库())?.basePrice).toBe(6000);
  });
});

describe("底价 0", () => {
  it("4 必填拦、保存拒（商机、订单、财务两条路）；库里旧 0 按没填显示", async () => {
    await 改({ phase: "商机", node: "方案敲定", contractAmount: null, contractCurrency: null });
    expect(await 存(甲, 0)).toMatchObject({ ok: false, error: expect.stringContaining("0") });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 0, basePriceCurrency: "CNY", updatedById: 甲.id } });
    expect(await 以(甲, () => 改节点(甲, 项目id, { phase: "商机", node: "成交推进" }))).toMatchObject({ ok: false, error: expect.stringContaining("底价") });
    await 改({ phase: "订单", node: "生产备货", contractAmount: 120000, contractCurrency: "USD" });
    for (const u of [甲, 财务]) expect(await 存(u, 0), u.name).toMatchObject({ ok: false });
    const p = await 详情(甲);
    expect(p.提成).toMatchObject({ 项目底价: null, 待补底价: true, 预估: null, 本人填: { 看到的: { 底价: null, 底价币种: null } } });
    expect(p.提成).not.toHaveProperty("提示");
    expect(p.底价提示).toEqual({ 能填: true, 本人: true });
    expect((await 详情(财务)).结算?.底价).toMatchObject({ 值: null, 财务能写: true });
  });

  it("5 按结算金额提成的、线下已结清的不要求填", async () => {
    await 改({ phase: "商机", node: "方案敲定", contractAmount: null, contractCurrency: null, commissionOfflineSettledAt: 时(0) });
    expect(await 以(甲, () => 改节点(甲, 项目id, { phase: "商机", node: "成交推进" }))).toMatchObject({ ok: true });
    await 改({ node: "方案敲定", commissionOfflineSettledAt: null });
    await 写能力开关("settle-pick", true);
    await setSetting("entCommissionRatesByUser", { [甲.id]: { 口径: "结算金额", 结算金额比例: 5 } });
    invalidateSettingsCache();
    expect(await 以(甲, () => 改节点(甲, 项目id, { phase: "商机", node: "成交推进" }))).toMatchObject({ ok: true });
  });

  it("10 库里 0、没固定：页面照没填交，财务能填结算、能确认（不固定）、能补；本人照旧能填", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 0, basePriceCurrency: "USD", updatedById: 甲.id } });
    const 看到的 = { 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null };
    expect(await 填(财务, { 看到的 })).toMatchObject({ ok: true, 变了: true });
    expect(await 确认(财务, null)).toMatchObject({ ok: true, 变了: true, 固定了提成: false, 没固定原因: expect.stringContaining("底价") });
    expect((await 库())?.fixedAt).toBeNull();
    expect(await 存(财务, 6000, { 结算币种: "CNY", 底价: null, 底价币种: null })).toMatchObject({ ok: true, 变了: true, 固定了: true });
  });

  it("10 续 库里 0 且已固定：不催、头部不标、不写待补，固定的数不变", async () => {
    const 固定 = { fixedAt: 时(0), fixedDeal: 120000, fixedBase: 0, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 36000 };
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 0, basePriceCurrency: "CNY", updatedById: 甲.id, ...固定 } });
    const p = await 详情(甲);
    expect(p.底价提示).toBeNull();
    expect(p.提成?.待补底价).toBeUndefined();
    expect(p.提成?.实际).toMatchObject({ 项目底价: 0, 合计: 36000 });
    expect(await 发()).toBe(0);
    expect(await 收件人()).toEqual([]);
    expect(await prisma.$transaction((tx) => 补发补底价提醒(tx, false, new Date(0)))).toMatchObject({ 符合: 0 });
    expect(await 库()).toMatchObject(固定);
  });
});

describe("提醒", () => {
  it("6 / 11 本人和财务都收；财务已收过、名单空，本人仍收到；本人的旧提醒不挡财务；再发不重复", async () => {
    const 三人 = [甲.id, 财务.id, 财二.id].sort();
    expect(await 发()).toBe(1);
    expect(await 收件人()).toEqual(三人);
    expect(await 发()).toBe(0);
    await prisma.entNotice.deleteMany({ where: { userId: 甲.id } });
    expect(await 发()).toBe(1);
    expect(await 收件人()).toEqual(三人);
    await prisma.entNotice.deleteMany({ where: { userId: { not: 甲.id } } });
    expect(await 发()).toBe(1);
    expect(await 收件人()).toEqual(三人);
    await prisma.entNotice.deleteMany();
    await setSetting(可标已开票键, []);
    expect(await 发()).toBe(1);
    expect(await 收件人()).toEqual([甲.id]);
    // 填上底价：几个人的都标已读
    await 存(甲, 5000);
    expect(await prisma.entNotice.count({ where: { readAt: null } })).toBe(0);
  });

  it("11 本人兼财务只收一条；市场管理当负责人（填不了）不收", async () => {
    await 改({ ownerId: 财务.id });
    expect(await 发()).toBe(1);
    expect(await 收件人()).toEqual([财务.id, 财二.id].sort());
    await prisma.entNotice.deleteMany();
    const 市场 = await 造人("mk", "测试市场管理", "marketing_mgr");
    忘掉企业版范围();
    await 改({ ownerId: 市场.id });
    await 发();
    expect(await 收件人()).toEqual([财务.id, 财二.id].sort());
  });

  it("11 导入建 3 个订单、导入改进订单、补发脚本：导入单不计提成、谁都不催（T-1143）；手动订单补发本人 0 条，财务照收", async () => {
    const 现在 = 时(0).toISOString();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await prisma.$transaction((tx) => 建项目(tx, { name: `编造导入${i}`, customerId: 客户id, stage: "生产备货", status: "OPEN", ownerId: 甲.id }, 现在, undefined, 管.id)));
    const 商机 = (await prisma.project.create({ data: { name: "编造商机", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "方案敲定", currency: "CNY" } })).id;
    await prisma.$transaction((tx) => 改项目(tx, 商机, { stage: "生产备货" }, { stage: "方案敲定", status: "OPEN" }, 现在, 管.id));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 商机 } })).phase).toBe("订单");
    for (const id of [...ids, 商机]) expect(await 收件人(id)).toEqual([]);
    await prisma.entNotice.deleteMany();
    await prisma.$transaction((tx) => 补发补底价提醒(tx, true, new Date(0)));
    expect(await prisma.entNotice.count({ where: { userId: 甲.id } })).toBe(0);
    expect(await prisma.entNotice.count({ where: { userId: 财务.id } })).toBe(1);
    expect(await 收件人()).toEqual([财务.id, 财二.id].sort());
  });
});
