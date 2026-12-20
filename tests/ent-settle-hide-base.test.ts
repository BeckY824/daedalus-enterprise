/**
 * T-0497 审后修复第 1 轮：「隐藏结算底价」开着时的写入口、没固定原因、合并申请快照。
 *   一、结算卡对页面给的底价是 null（隐底价开着），所以确认结算 / 填结算不能再拿底价核对页面和库（库里已有底价也要通过）
 *   二、隐底价开着时，填结算 / 存项目底价 服务端拒写底价
 *   三、结算金额口径没固定的原因报「待配比例」，不报「没底价」
 *   四、合并申请快照里隐底价开着不带底价数
 * 测试数据都是编的；时间一律用注入的固定时钟（基 + 分钟），不依赖今天的日期。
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
import { 填结算, 确认结算 } from "@/lib/project/settle-write";
import { 存项目底价 } from "@/lib/project/commission-db";
import { 没固定原因, 隐底价不能写底价话, 填数对不上话, 确认数对不上话 } from "@/lib/project/settle-words";
import { 读快照 } from "@/lib/enterprise/merge-request";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人;
let 项目id = "", 客户id = "";

const 基 = 1_950_000_000_000; // 固定的一个毫秒时刻（只当「基准」用，不代表哪一天）
const 时 = (分: number) => new Date(基 + 分 * 60_000);
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 读项目 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 读提成 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
/** 每人选开着；隐底价按参数；财务管理开着 */
const 开关 = async (隐: boolean) => {
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  await 写能力开关("settle-base-off", 隐 ? true : undefined);
};
const 设比例 = async (v: Record<string, unknown>) => {
  await prisma.setting.upsert({ where: { key: "entCommissionRatesByUser" }, update: { value: JSON.stringify(v) }, create: { key: "entCommissionRatesByUser", value: JSON.stringify(v) } });
  invalidateSettingsCache();
};
const 填 = (补: Record<string, unknown> = {}, 分 = 1) => 以(管, () => 填结算(管, 项目id, { 结算金额: 110000, 币种: "CNY", ...补 } as never, 时(分)));
/** 页面（隐底价开着）确认：底价给 null（结算卡不给底价） */
const 页面确认 = (底价: number | null, 分 = 2) => 以(管, () => 确认结算(管, 项目id, { 结算金额: 110000, 币种: "CNY", 底价 }, 时(分)));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({
    data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" },
  });
  项目id = p.id; 客户id = c.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("一、隐底价开着：库里已有底价，确认 / 填结算不拿底价核对", () => {
  it("确认结算：页面按结算卡给的底价 null 提交，库里底价 100000：通过并按结算金额口径固定；隐底价关着同样的提交仍然拒（对照）", async () => {
    await 开关(true);
    await 设比例({ [销售.id]: { 结算金额比例: 5 } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect((await 填()).ok, "先填结算（页面没带底价）").toBe(true);
    const r = await 页面确认(null);
    expect(r, "隐底价开着：底价以库为准，不核页面").toMatchObject({ ok: true, 固定了提成: true });
    expect(await 读提成()).toMatchObject({ fixedMode: "结算金额", fixedTotal: 5500, basePrice: 100000 });
  });
  it("确认结算：隐底价关着，页面底价 null、库里 100000 = 对不上，拒（旧行为一字不动）", async () => {
    await 开关(false);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect((await 填()).ok).toBe(true);
    expect(await 页面确认(null)).toEqual({ ok: false, error: 确认数对不上话 });
    expect((await 读项目()).settleStatus).toBe("待确认");
  });
  it("填结算：带「看到的」底价 null、库里 100000，隐底价开着通过；关着拒（对照）", async () => {
    const 看 = { 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null };
    await 开关(true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect((await 填({ 看到的: 看 })).ok, "隐底价开着").toBe(true);
    expect((await 读项目()).settleAmount).toBe(110000);
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: null, settleCurrency: null, settleStatus: null } });
    await 开关(false);
    expect(await 填({ 看到的: 看 }, 5)).toEqual({ ok: false, error: 填数对不上话 });
  });
});

describe("二、隐底价开着：服务端拒写底价", () => {
  it("填结算：带底价（含 null 清空）都拒，库里底价、结算金额一格不动；关着带底价照常写（对照）", async () => {
    await 开关(true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect(await 填({ 底价: 50000 })).toEqual({ ok: false, error: 隐底价不能写底价话 });
    expect(await 填({ 底价: null }, 2)).toEqual({ ok: false, error: 隐底价不能写底价话 });
    expect((await 读提成())?.basePrice).toBe(100000);
    expect(await 读项目()).toMatchObject({ settleAmount: null, settleStatus: null });
    await 开关(false);
    expect((await 填({ 底价: 50000 }, 3)).ok).toBe(true);
    expect((await 读提成())?.basePrice).toBe(50000);
  });
  it("存项目底价（补结算底价入口）：隐底价开着拒、库不动；关着照常（对照）", async () => {
    await 开关(true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect(await 以(管, () => 存项目底价(管, 项目id, 50000, 时(1)))).toEqual({ ok: false, error: 隐底价不能写底价话 });
    expect((await 读提成())?.basePrice).toBe(100000);
    await 开关(false);
    expect(await 以(管, () => 存项目底价(管, 项目id, 50000, 时(2)))).toMatchObject({ ok: true, 变了: true });
  });
});

describe("三、结算金额口径没固定：原因报「待配比例」", () => {
  it("隐底价开着、没配比例、没底价：确认后没固定，原因 = 待配比例（不是没底价）", async () => {
    await 开关(true);
    expect((await 填()).ok).toBe(true);
    const r = await 页面确认(null);
    expect(r).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.待配比例 });
  });
  it("每人选开着（隐底价关）、负责人选了结算金额口径但没配比例：同样报待配比例", async () => {
    await 开关(false);
    await 设比例({ [销售.id]: { 口径: "结算金额" } });
    expect((await 填()).ok).toBe(true);
    expect(await 页面确认(null)).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.待配比例 });
  });
  it("底价口径（没选结算金额）没填底价：仍报没底价（对照，旧行为不动）", async () => {
    await 开关(false);
    expect((await 填()).ok).toBe(true);
    expect(await 页面确认(null)).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.没底价 });
  });
});

describe("四、合并申请快照：隐底价开着不带底价数", () => {
  it("提成一栏：隐底价关着「底价 300，未固定」；开着只写「未固定」，已固定的合计照给", async () => {
    const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id } });
    const [A, B] = await Promise.all([客户id, c2.id].map((id) => prisma.customer.findUniqueOrThrow({ where: { id } })));
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 300 } });
    await 开关(false);
    expect((await 读快照(prisma, A as never, B as never)).项目[项目id].提成).toBe("底价 300，未固定");
    await 开关(true);
    const 快 = await 读快照(prisma, A as never, B as never);
    expect(快.项目[项目id].提成).toBe("未固定");
    expect(快.项目[项目id].提成, "提成一栏不出现底价数").not.toContain("300");
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedAt: 时(1), fixedTotal: 5500 } });
    expect((await 读快照(prisma, A as never, B as never)).项目[项目id].提成).toBe("已固定 5500");
  });
});
