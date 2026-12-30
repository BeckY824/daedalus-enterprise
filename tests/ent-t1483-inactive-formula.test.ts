/**
 * T-1483 审查探针（停用同事 × 分档 / 结算金额 / 公式）；夹具抄自 T-0699 U1：提成公式的保存（权限、版本、同一事务、留痕）和公式缺了 / 坏了时的安全。固定、补固定、提成卡在 ent-t0699-formula-fix.test.ts。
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
import { 读按人提成数据 } from "@/packs/finance/lib/commission-formula-settings";
import { 读组织 } from "@/lib/enterprise/org";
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


const 停 = async (u: 人) => { await prisma.user.update({ where: { id: u.id }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };
const 确认好 = () => prisma.project.update({ where: { id: pid }, data: { settleStatus: "已确认", settleConfirmedAt: 时(0) } });
const 固 = () => prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } });
const 名单 = async () => 以(管, async () => 读按人提成数据(管, await 读组织(), await prisma.user.findMany({ orderBy: { createdAt: "asc" } })));
const 分档 = [{ 起: 0, 比例: 10 }, { 起: 10000, 比例: 20 }];

describe("T-1483 公式口径的停用同事", () => {
  const 备 = async () => { await 写(比例键, { [甲.id]: { 口径: "公式" }, [乙.id]: { 底价比例: 4 } }); await 写(公式键, { [甲.id]: { 版本: 1, ...式(2) } }); await 停(甲); };
  it("列出：带公式和版本、标停用、排最后；没定过的停用人不列", async () => {
    await 备(); await 停(销管);
    const d = await 名单();
    expect(d.人们.at(-1)).toMatchObject({ id: 甲.id, 停用: true });
    expect(d.人们.some((u) => u.id === 销管.id)).toBe(false);
    expect(d.公式?.按人[甲.id]).toMatchObject({ 版本: 1, 公式: 式(2) });
  });
  it("改公式、试算能用；旧版本再存拒；只改别人不冲掉；换走口径 = 清掉", async () => {
    await 备();
    expect(await 以(财务, () => 读公式试算(甲.id, 式(3)))).toMatchObject({ ok: true, 会固定: { 当场: false } });
    const 看到的 = { 版本: 1, 口径: "公式" as const };
    expect(await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 式(3), 看到的 } }))).toMatchObject({ ok: true, 变了: true, 补固定: 0 });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(9), 看到的 } }))).toMatchObject({ ok: false, error: expect.stringContaining("刚被别人改过") });
    expect(await 以(管, () => 改按人提成比例({ [乙.id]: { 底价比例: 5 } }))).toMatchObject({ ok: true });
    expect([(await 库(比例键))[甲.id], (await 库(公式键))[甲.id]]).toEqual([{ 口径: "公式" }, { 版本: 2, ...式(3) }]);
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 口径: "底价", 看到的口径: "公式", 看到的公式版本: 2 } }))).toMatchObject({ ok: true });
    expect((await 库(比例键))[甲.id]).toBeUndefined();
    expect((await 名单()).人们.some((u) => u.id === 甲.id)).toBe(false);
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(3), 看到的: { 版本: 2, 口径: "底价" } } }))).toMatchObject({ ok: false, error: expect.stringContaining("不在组织里") });
  });
  it.each([[false], [true]])("没就绪到就绪补固定（停用=%s）：结果和在职一样，再改不动已固定的", async (停用) => {
    await 写(比例键, { [甲.id]: { 口径: "结算金额" } }); await 确认好(); if (停用) await 停(甲);
    expect(await 以(管, () => 读公式试算(甲.id, 式(2)))).toMatchObject({ ok: true, 会固定: { 当场: true, 条数: 1, 合计: [{ 币种: "CNY", 数: 1400 }] } });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(2), 看到的: { 版本: null, 口径: "结算金额" } } }))).toEqual({ ok: true, 变了: true, 补固定: 1 });
    const 前 = await 固(); expect(前).toMatchObject({ fixedTotal: 1400, fixedOwnerId: 甲.id, fixedMode: "公式" });
    expect(await 以(管, () => 存提成公式({ [甲.id]: { 公式: 式(8), 看到的: { 版本: 1, 口径: "公式" } } }))).toEqual({ ok: true, 变了: true, 补固定: 0 });
    expect(await 固()).toEqual(前);
  });
});

describe("T-1483 分档、结算金额的停用同事", () => {
  it("分档：改、拿旧档位表存被拒、清都行，只改别人不冲掉", async () => {
    await 写(比例键, { [甲.id]: { 溢价分档: 分档 } }); await 停(甲);
    expect((await 名单()).比例[甲.id].溢价分档).toEqual(分档);
    const 新档 = [{ 起: 0, 比例: 11 }, { 起: 10000, 比例: 22 }];
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 溢价分档: 新档, 看到的: { 溢价分档: 分档 } } } as never))).toMatchObject({ ok: true });
    expect(await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价比例: 5, 看到的: { 溢价分档: 分档 } } } as never))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 改按人提成比例({ [乙.id]: { 溢价比例: 5 } }))).toMatchObject({ ok: true });
    expect((await 库(比例键))[甲.id]).toEqual({ 溢价分档: 新档 });
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 溢价比例: null, 看到的: { 溢价分档: 新档 } } } as never))).toMatchObject({ ok: true });
    expect((await 库(比例键))[甲.id]).toBeUndefined();
  });
  it.each([[false], [true]])("待配到配好补固定（停用=%s）：和在职一样，再改不动", async (停用) => {
    await 写(比例键, { [甲.id]: { 口径: "结算金额" } }); await 确认好(); if (停用) await 停(甲);
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 结算金额比例: 5 } }))).toMatchObject({ ok: true });
    const 前 = await 固(); expect(前).toMatchObject({ fixedTotal: 5000, fixedMode: "结算金额" });
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 结算金额比例: 6 } }))).toMatchObject({ ok: true });
    expect(await 固()).toEqual(前);
  });
});

describe("T-1483 拦得住", () => {
  it("停用没定过、没这个人、原型键：三个入口都拒，一字不写；普通成员、销售管理对定过的停用人也拒", async () => {
    await 写(比例键, { [甲.id]: { 口径: "公式" } }); await 停(甲); await 停(乙);
    const 前 = await 库(比例键);
    for (const id of [乙.id, "没这个人", "constructor"]) {
      expect(await 以(管, () => 改按人提成比例({ [id]: { 底价比例: 5 } })), id).toMatchObject({ ok: false });
      expect(await 以(管, () => 存提成公式({ [id]: { 公式: 式(), 看到的: 新 } })), id).toMatchObject({ ok: false });
      expect(await 以(管, () => 读公式试算(id, 式())), id).toMatchObject({ ok: false });
    }
    const 丁 = await 造人("s3", "测试丁", "SALES", "sales"); 忘掉企业版范围();
    for (const u of [丁, 销管]) {
      expect(await 以(u, () => 改按人提成比例({ [甲.id]: { 底价比例: 5 } }))).toMatchObject({ ok: false, error: expect.stringContaining("没有权限") });
      expect(await 以(u, () => 存提成公式({ [甲.id]: { 公式: 式(), 看到的: { 版本: null, 口径: "公式" } } }))).toMatchObject({ ok: false, error: expect.stringContaining("没有权限") });
      expect(await 以(u, () => 读公式试算(甲.id, 式()))).toMatchObject({ ok: false, error: expect.stringContaining("没有权限") });
    }
    expect([await 库(比例键), await 库(公式键)]).toEqual([前, null]);
  });
});
