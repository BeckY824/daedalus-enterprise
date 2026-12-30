/**
 * T-0699 U1：提成公式的保存（权限、版本、同一事务、留痕）和公式缺了 / 坏了时的安全。固定、补固定、提成卡在 ent-t0699-formula-fix.test.ts。
 * 数据都是编的；时间用注入的固定时钟（基 + 分钟）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 没固定原因, 提成公式动作 } from "@/lib/project/settle-words";
import { 读项目提成, 读底价提示, 提醒补底价 } from "@/packs/finance/lib/commission-db";
import { 读底价格 } from "@/packs/finance/lib/base-price-required";
import { 存提成公式 as 存公式库 } from "@/packs/finance/lib/commission-formula-db";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 存提成公式, 读公式试算 } from "@/packs/finance/ui/projects/commission-formula-actions";
import type { 公式 } from "@/packs/finance/lib/commission-formula";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 只读管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人;
let pid = "", 费启 = "", 费停 = "";
const 时 = (分: number) => new Date(1_950_000_000_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 比例键 = "entCommissionRatesByUser", 公式键 = "entCommissionFormulaByUser";
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 库 = async (key: string) => JSON.parse((await prisma.setting.findUnique({ where: { key } }))?.value ?? "null");
const 写 = async (key: string, v: unknown) => {
  const value = typeof v === "string" ? v : JSON.stringify(v);
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
};
const 痕 = () => prisma.auditLog.findMany({ where: { action: 提成公式动作 }, orderBy: { at: "asc" } });
const 式 = (比例 = 2): 公式 => ({ 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例 }], 下限: null, 上限: null });
const 新 = { 版本: null, 口径: "底价" as const };
const 卡 = async (u: 人) => (await 以(u, async () => 读项目提成(u, await prisma.project.findUniqueOrThrow({ where: { id: pid } }), [], await 权限组织(), () => "某人", prisma)))!;

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  只读管 = await 造人("sys", "测试只读管理员", "ADMIN", "admin");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  乙 = await 造人("s2", "测试乙", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } });
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY" } });
  费启 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  费停 = (await prisma.entCustomFeeField.create({ data: { name: "编造佣金", fillRoles: "[\"sales\"]", enabled: false } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

describe("保存", () => {
  it("财务（只读管理员）、总管理能存：公式和口径一起落库，别的比例留着，留一条前后完整公式", async () => {
    await 写(比例键, { [甲.id]: { 底价比例: 3, 以后的字段: 1 }, 离职的人: { 底价比例: 1 } });
    expect(await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }))).toEqual({ ok: true, 变了: true, 补固定: 0 });
    expect(await 库(公式键)).toEqual({ [甲.id]: { 版本: 1, ...式() } });
    expect(await 库(比例键)).toEqual({ [甲.id]: { 底价比例: 3, 以后的字段: 1, 口径: "公式" }, 离职的人: { 底价比例: 1 } });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(5), 看到的: { 版本: 1, 口径: "公式" } } }))).toEqual({ ok: true, 变了: true, 补固定: 0 });
    const 志 = await 痕();
    expect(志).toHaveLength(2);
    expect(JSON.parse(志.find((x) => x.userId === 管.id)!.detail!)).toMatchObject({ userId: 甲.id, 前: { 口径: "公式", 公式: { 版本: 1, ...式() } }, 后: { 口径: "公式", 公式: { 版本: 2, ...式(5) } } });
  });
  it("一字没改 = 没变：不升版本、不留痕；换走口径再存同一个公式只改口径", async () => {
    await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }));
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: { 版本: 1, 口径: "公式" } } }))).toEqual({ ok: true, 变了: false, 补固定: 0 });
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 口径: "底价", 看到的口径: "公式", 看到的公式版本: 1 } }))).toMatchObject({ ok: true });
    expect((await 库(公式键))[甲.id].版本, "换走口径公式还留着").toBe(1);
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: { 版本: 1, 口径: "底价" } } }))).toMatchObject({ ok: true, 变了: true });
    expect([(await 库(公式键))[甲.id].版本, (await 库(比例键))[甲.id].口径, (await 痕()).length]).toEqual([1, "公式", 2]);
  });
  it("两人先后保存：版本旧的、口径被别人改过的，整批拒绝，同批别人的也不写", async () => {
    await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }));
    const 前 = [await 库(公式键), await 库(比例键)];
    const 话 = "测试甲的公式刚被别人改过，没存；请刷新页面再改";
    expect(await 以(财务, () => 存提成公式({ [乙.id]: { 公式: 式(), 看到的: 新 }, [甲.id]: { 公式: 式(9), 看到的: 新 } }))).toEqual({ ok: false, error: 话 });
    await 以(管, () => 改按人提成比例({ [甲.id]: { 口径: "结算金额", 结算金额比例: 5, 看到的口径: "公式", 看到的公式版本: 1 } }));
    expect(await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 式(9), 看到的: { 版本: 1, 口径: "公式" } } }))).toEqual({ ok: false, error: 话 });
    expect(await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 式(9) } } as never))).toMatchObject({ ok: false });
    expect(await 库(公式键)).toEqual(前[0]);
    expect((await 痕())).toHaveLength(1);
  });
  it("库里那份坏了：看到坏的版本才能重配；整份认不出来就不写", async () => {
    await 写(公式键, { [甲.id]: { 版本: 4, 行: "坏" } });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }))).toMatchObject({ ok: false });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: { 版本: 4, 口径: "底价" } } }))).toMatchObject({ ok: true });
    expect((await 库(公式键))[甲.id].版本).toBe(5);
    await 写(公式键, "{坏");
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }))).toMatchObject({ ok: false });
    expect((await prisma.setting.findUniqueOrThrow({ where: { key: 公式键 } })).value).toBe("{坏");
  });
  it("停用、删掉、认不出的项和不在职的人：拒，一字不写", async () => {
    const 项 = (x: string) => ({ 行: [{ 项们: [{ 项: x, 号: "+" }], 比例: 1 }], 下限: null, 上限: null }) as 公式;
    const 存 = (u: string, f: 公式) => 以(管, () => 存提成公式({ [u]: { 公式: f, 看到的: 新 } }));
    expect(await 存(甲.id, 项(`费用:${费停}`))).toEqual({ ok: false, error: "测试甲：「编造佣金」已停用，换一个项再保存" });
    expect(await 存(甲.id, 项("费用:gone"))).toMatchObject({ ok: false });
    expect(await 存(甲.id, 项("process.exit"))).toMatchObject({ ok: false });
    expect(await 存("没这个人", 式())).toMatchObject({ ok: false });
    expect(await 库(公式键)).toBeNull();
    expect(await 存(甲.id, 项(`费用:${费启}`))).toMatchObject({ ok: true });
  });
  it("销售、销售管理、不在财务名单的只读管理员：直接调保存被拒，一字不写；「每人选」没开也不收", async () => {
    for (const u of [甲, 乙, 销管, 只读管]) {
      expect(await 以(u, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } })), u.name).toEqual({ ok: false, error: "没有权限改提成公式" });
      expect(await 以(u, () => 存公式库(u, { [甲.id]: { 公式: 式(), 看到的: 新 } }, 时(1))), u.name).toMatchObject({ ok: false });
    }
    await 写能力开关("settle-pick", undefined);
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }))).toMatchObject({ ok: false });
    expect([await 库(公式键), await 库(比例键), (await 痕()).length]).toEqual([null, null, 0]);
  });
  it("旧页面改按人比例不能冲掉公式：没带看到的口径 = 拒，不写、不补固定；带着看到「公式」才换得走；不碰口径的照存", async () => {
    await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }));
    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "已确认", settleConfirmedAt: 时(0) } }); // 先存公式再确认：保存那一刻不补固定
    const 前 = await 库(比例键), 换 = { 口径: "结算金额" as const, 结算金额比例: 5 };
    for (const x of [换, { ...换, 看到的口径: "底价" as const }, { 口径: "底价" as const }])
      expect(await 以(管, () => 改按人提成比例({ [乙.id]: { 底价比例: 1 }, [甲.id]: x }))).toEqual({ ok: false, error: "测试甲的结算口径刚被别人改过，没存；请刷新页面再改" });
    expect(await 库(比例键)).toEqual(前);
    const 固定于 = async () => (await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).fixedAt;
    expect(await 固定于()).toBeNull();
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 底价比例: 3 } }))).toMatchObject({ ok: true, 变了: true });
    expect((await 库(比例键))[甲.id].口径).toBe("公式");
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { ...换, 看到的口径: "公式", 看到的公式版本: 1 } }))).toMatchObject({ ok: true, 变了: true });
    expect(await 固定于()).not.toBeNull();
  });
  it("从公式换走也核版本：别人刚把公式改成第 2 版，拿着第 1 版（或没带版本的旧页面）换走被拒，不写、不补固定；带第 2 版才行", async () => {
    await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }));
    await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 式(9), 看到的: { 版本: 1, 口径: "公式" } } }));
    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "已确认", settleConfirmedAt: 时(0) } });
    const 前 = await 库(比例键), 换 = { 口径: "结算金额" as const, 结算金额比例: 5, 看到的口径: "公式" as const };
    for (const x of [换, { ...换, 看到的公式版本: 1 }, { ...换, 看到的公式版本: null }, { ...换, 口径: "底价" as const, 看到的公式版本: 1 }])
      expect(await 以(管, () => 改按人提成比例({ [甲.id]: x }))).toEqual({ ok: false, error: "测试甲的公式刚被别人改过，没存；请刷新页面再改" });
    expect(await 库(比例键)).toEqual(前);
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).fixedAt).toBeNull();
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { ...换, 看到的公式版本: 2 } }))).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } }))).toMatchObject({ fixedMode: "结算金额", fixedTotal: 5000 });
  });
  it("销售本人、组员、销售管理、不在财务名单的只读管理员：试算和换走口径直接调动作都被拒，不带回一个数", async () => {
    await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
    await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }));
    const 前 = [await 库(公式键), await 库(比例键)];
    for (const u of [甲, 乙, 销管, 只读管]) {
      for (const f of [undefined, 式(3)]) expect(await 以(u, () => 读公式试算(甲.id, f)), u.name).toEqual({ ok: false, error: "没有权限改提成公式" });
      expect(await 以(u, () => 改按人提成比例({ [甲.id]: { 口径: "底价", 看到的口径: "公式", 看到的公式版本: 1 } })), u.name).toEqual({ ok: false, error: "没有权限改提成比例" });
    }
    expect([await 库(公式键), await 库(比例键)]).toEqual(前);
    for (const u of [管, 财务]) expect(await 以(u, () => 读公式试算(甲.id, 式(3))), u.name).toMatchObject({ ok: true, 项目们: [{ id: pid }], 会固定: { 当场: false } });
  });
  it("试算：结算填了没确认就按填的数，写明「还没确认」；没填才用合同、预计的数，也写明；确认后不带这句", async () => {
    const 看 = async (data: Parameters<typeof prisma.project.update>[0]["data"]) => { await prisma.project.update({ where: { id: pid }, data }); const r = await 以(财务, () => 读公式试算(甲.id, 式())) as { 项目们: { 取值: { 结算金额: number | null }; 结算注?: string }[] }; return [r.项目们[0].取值.结算金额, r.项目们[0].结算注]; };
    expect(await 看({ amount: 50000, contractAmount: null, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" })).toEqual([100000, "还没确认"]);
    expect(await 看({ settleStatus: "已确认" })).toEqual([100000, undefined]);
    expect(await 看({ settleAmount: null, settleStatus: null, contractAmount: 80000, contractCurrency: "CNY" })).toEqual([80000, "结算金额没填，先用合同金额"]);
    expect(await 看({ contractAmount: null })).toEqual([50000, "结算金额没填，先用预计成交金额"]);
  });
  it("按人比例那个动作不收「公式」（没有公式的口径不许落库）", async () => {
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 口径: "公式" } }))).toMatchObject({ ok: false });
    expect(await 库(比例键)).toBeNull();
  });
  it("留痕只给看得到底价的人：销售管理的操作日志里没有这条，总管理、财务有；不论隐藏开关开没开", async () => {
    await prisma.entMember.update({ where: { userId: 管.id }, data: { managerId: 销管.id } }); // 让做这事的人落在销管的范围里
    忘掉企业版范围();
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: 新 } }))).toMatchObject({ ok: true, 变了: true });
    const 有 = async (范围: Parameters<typeof 读操作日志>[0], 我?: 人) => (await 读操作日志(范围, 我)).some((r) => r.action === 提成公式动作);
    for (const 隐 of [undefined, true]) {
      await 写能力开关("settle-base-off", 隐);
      expect(await 有({ 全部: false, 人们: [管.id, 销管.id] }, 销管)).toBe(false);
      expect(await 有({ 全部: true }, 销管)).toBe(false);
      expect(await 有({ 全部: true })).toBe(false);
      expect(await 有({ 全部: true }, 只读管)).toBe(false);
      expect(await 有({ 全部: true }, 管)).toBe(true);
      expect(await 有({ 全部: true }, 财务)).toBe(true);
    }
  });
});

describe("公式缺了、坏了：不出数、不固定，绝不落进两段算法或结算金额", () => {
  const 确认 = (分: number) => 以(财务, () => 确认结算(财务, pid, { 结算金额: 100000, 币种: "CNY", 底价: 70000 }, 时(分)));
  it.each([["缺了", null], ["坏了", { 版本: 1, 行: "坏" }]])("公式%s：不固定、说得出原因，提成卡不出数、不催底价，不退回两段算法", async (_名, 存的) => {
    await 写(比例键, { [甲.id]: { 口径: "公式", 底价比例: 2, 溢价比例: 30, 结算金额比例: 5 } });
    if (存的) await 写(公式键, { [甲.id]: 存的 });
    expect(await 确认(1)).toMatchObject({ ok: true, 固定了提成: false });
    expect(await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).toMatchObject({ fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null });
    const p = await prisma.project.findUniqueOrThrow({ where: { id: pid } });
    expect(await 没固定的原因(prisma, p)).toBe(没固定原因.公式没算);
    const t = await 卡(管);
    expect([t.口径, t.公式?.预估, t.预估, t.结算金额预估, t.实际, t.结算金额实际, t.公式?.没数, t.分档没数, t.每人[0].金额]).toEqual(["公式", null, null, null, null, null, 没固定原因.公式没算, undefined, null]);
    await prisma.entCommission.update({ where: { projectId: pid }, data: { basePrice: null } });
    expect((await 卡(管)).待补底价).toBeUndefined();
    expect(await 读底价格(prisma, pid)).toEqual({ 填了: false, 不要: true });
    expect(await 以(甲, async () => 读底价提示(甲, p, await 权限组织(), prisma))).toBeNull();
    expect(await 提醒补底价(prisma, pid)).toBe(0);
  });
  it("选公式的人停用、订单还在他名下：按他的公式固定，不退回两段；「每人选」关着仍按两段", async () => {
    await 写(比例键, { [甲.id]: { 口径: "公式", 底价比例: 2, 溢价比例: 30 } });
    await 写(公式键, { [甲.id]: { 版本: 1, ...式() } });
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    忘掉企业版范围();
    await 写能力开关("settle-pick", undefined);
    expect(await 卡(管)).toMatchObject({ 口径: "底价", 预估: { 合计: 10400 } });
    await 写能力开关("settle-pick", true);
    expect(await 卡(管)).toMatchObject({ 口径: "公式", 预估: null, 公式: { 预估: { 合计: 1400 } } });
    expect(await 确认(1)).toMatchObject({ ok: true, 固定了提成: true });
    expect(await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).toMatchObject({ fixedTotal: 1400, fixedMode: "公式", fixedRateBase: null });
  });
  it("「每人选」没开：库里存了公式也和从前一样按两段固定 1,400 + 9,000 = 10,400", async () => {
    await 写(比例键, { [甲.id]: { 口径: "公式" } });
    await 写(公式键, { [甲.id]: { 版本: 1, ...式(50) } });
    await 写能力开关("settle-pick", undefined);
    expect((await 卡(管))).toMatchObject({ 口径: "底价", 预估: { 合计: 10400 } });
    expect(await 确认(1)).toMatchObject({ ok: true, 固定了提成: true });
    expect(await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).toMatchObject({ fixedTotal: 10400, fixedMode: null, fixedRateBase: 2, fixedRatePremium: 30, fixedCurrency: null, fixedFormula: null });
  });
});
