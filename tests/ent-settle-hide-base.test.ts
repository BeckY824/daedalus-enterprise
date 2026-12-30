/**
 * T-0497 审后修复第 1 轮 + T-0696（E-1508 / E-1513）：「隐藏结算底价」开着时的写入口、没固定原因、合并申请快照。
 *   一、隐底价不藏财务 / 总管理：财务 / 总管理的结算卡照给底价，确认结算 / 填结算照核底价
 *   二、存项目底价：销售（销管同销售）被拒，按底价提成的负责人本人订单阶段也能填；财务 / 总管理照写
 *   三、没固定的原因看负责人自己的口径（隐底价不再强制结算金额口径）
 *   四、合并申请快照里隐底价开着不带底价数
 *   五、合进主线后：比例可改（T-0749）、打标不催（T-0750）、换币种核对（T-0610）在隐底价开着时照旧
 *   六、三个开关全关：和改前一样（这一条在改前代码上也要绿）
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
import { 填结算, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 存项目底价, 改按人提成比例, 读底价提示, 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 结算格of } from "@/packs/finance/lib/settle-card";
import { 项目结算可见 } from "@/app/(app)/customers/[id]/history-data";
import { 读组织 } from "@/lib/enterprise/org";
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

describe("一、隐底价开着：财务 / 总管理照看底价，确认 / 填结算照核底价（T-0696）", () => {
  it("确认结算：隐底价开着、库里底价 100000，页面按 null 提交 = 对不上，拒（和关着一样）；页面带对的底价才过", async () => {
    await 开关(true);
    await 设比例({ [销售.id]: { 结算金额比例: 5 } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect((await 填()).ok, "先填结算").toBe(true);
    expect(await 页面确认(null)).toEqual({ ok: false, error: 确认数对不上话 });
    expect((await 读项目()).settleStatus).toBe("待确认");
    expect(await 页面确认(100000, 3)).toMatchObject({ ok: true, 固定了提成: true });
  });
  it("填结算：隐底价开着，带「看到的」底价 null、库里 100000 = 对不上，拒（和关着一样）", async () => {
    const 看 = { 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null };
    await 开关(true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    expect(await 填({ 看到的: 看 })).toEqual({ ok: false, error: 填数对不上话 });
  });
});

describe("二、隐底价开着：写底价只拦销售，按底价提成的负责人本人能填，财务只补空的（E-1540 第 5 条）", () => {
  it("填结算（财务 / 总管理）：隐底价开着，财务补过的底价照常能改", async () => {
    await 开关(true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY", updatedById: 管.id } });
    expect((await 填({ 底价: 50000 })).ok).toBe(true);
    expect((await 读提成())?.basePrice).toBe(50000);
  });
  it("存项目底价：负责人选了结算金额口径（底价对他藏）：他自己写被拒、库不动；总管理 / 财务照写", async () => {
    await 开关(true);
    await 设比例({ [销售.id]: { 口径: "结算金额", 结算金额比例: 5 } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY", updatedById: 管.id } });
    expect(await 以(销售, () => 存项目底价(销售, 项目id, 50000, 时(1)))).toEqual({ ok: false, error: 隐底价不能写底价话 });
    expect((await 读提成())?.basePrice).toBe(100000);
    expect(await 以(管, () => 存项目底价(管, 项目id, 50000, 时(2)))).toMatchObject({ ok: true, 变了: true });
  });
  it("存项目底价：负责人按底价提成（没选过 = 底价）：订单阶段他本人能填；隐底价关着也一样能填（E-1540 第 5 条）", async () => {
    await 开关(true);
    expect(await 以(销售, () => 存项目底价(销售, 项目id, 50000, 时(1)))).toMatchObject({ ok: true, 变了: true });
    expect((await 读提成())?.basePrice).toBe(50000);
    await 开关(false);
    expect(await 以(销售, () => 存项目底价(销售, 项目id, 60000, 时(2)))).toMatchObject({ ok: true, 变了: true });
  });
  it("存项目底价：同样底价口径的项目，别的销售（销管同销售）不能写", async () => {
    await 开关(true);
    const 乙 = await 造人("s2", "测试销售乙", "SALES", "sales");
    const 销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
    // 看不到这个项目的（视野外）直接是「项目不在」；服务端兜底的话术由上一条（负责人选了结算金额）钉住
    expect((await 以(乙, () => 存项目底价(乙, 项目id, 1, 时(1)))).ok).toBe(false);
    expect((await 以(销管, () => 存项目底价(销管, 项目id, 1, 时(2)))).ok).toBe(false);
    expect(await 读提成()).toBeNull();
  });
});

describe("三、没固定的原因：看负责人自己的口径，隐底价不再强制", () => {
  it("隐底价开着、负责人没选过口径（= 底价）、没底价：报没底价，不再是待配比例（不强制结算金额口径）", async () => {
    await 开关(true);
    expect((await 填()).ok).toBe(true);
    expect(await 页面确认(null)).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.没底价 });
  });
  it("隐底价开着、负责人自己选了结算金额口径但没配比例：报待配比例", async () => {
    await 开关(true);
    await 设比例({ [销售.id]: { 口径: "结算金额" } });
    expect((await 填()).ok).toBe(true);
    expect(await 页面确认(null)).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: 没固定原因.待配比例 });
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

describe("五、合进主线后，隐底价开着也不碰主线已有的规矩", () => {
  it("T-0749：按结算金额提成的人，底价、溢价比例照样能单独改，只动交上来的那一格", async () => {
    await 开关(true);
    await 设比例({ [销售.id]: { 口径: "结算金额", 结算金额比例: 5, 溢价比例: 30 } });
    expect(await 以(管, () => 改按人提成比例(管, { [销售.id]: { 底价比例: 3 } }))).toMatchObject({ ok: true, 变了: true });
    const 存 = await prisma.setting.findUniqueOrThrow({ where: { key: "entCommissionRatesByUser" } });
    expect(JSON.parse(存.value)).toEqual({ [销售.id]: { 口径: "结算金额", 结算金额比例: 5, 溢价比例: 30, 底价比例: 3 } });
  });
  it("T-0750：线下结清、待判定的订单，按底价的负责人本人和总管理头部都不标「没填底价」；没打标的照标", async () => {
    await 开关(true);
    const org = await 读组织();
    const 标 = async (u: 人) => 读底价提示(u, await 读项目(), org, prisma);
    expect(await 标(销售)).toEqual({ 能填: true, 本人: true });
    expect(await 标(管)).toEqual({ 能填: true });
    for (const 打 of [{ commissionOfflineSettledAt: 时(1) }, { commissionOfflineSettledAt: null, commissionOfflinePendingAt: 时(1) }]) {
      await prisma.project.update({ where: { id: 项目id }, data: 打 });
      for (const u of [销售, 管]) expect(await 标(u), u.name).toBeNull();
    }
  });
  it("T-0610：负责人本人在订单阶段填底价，看到的币种和要记的不一样就拒、不写；一样才写", async () => {
    await 开关(true);
    const 存 = (币: string) => 以(销售, () => 存项目底价(销售, 项目id, 50000, 时(1), undefined, 币));
    expect(await 存("USD")).toMatchObject({ ok: false, error: expect.stringContaining("USD") });
    expect(await 读提成()).toBeNull();
    expect(await 存("CNY")).toMatchObject({ ok: true, 变了: true });
    expect(await 读提成()).toMatchObject({ basePrice: 50000, basePriceCurrency: "CNY" });
  });
});

describe("六、开关全关 = 改前", () => {
  it("财务管理、每人选、隐底价都关：存过的口径不作数，负责人、销管、总管理照看底价，只有负责人能填，没有结算卡", async () => {
    for (const k of ["finance-mgmt", "settle-pick", "settle-base-off"]) await 写能力开关(k, undefined);
    const 销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
    await 设比例({ [销售.id]: { 口径: "结算金额", 结算金额比例: 5, 底价比例: 2, 溢价比例: 30 } });
    const org = await 读组织();
    for (const u of [销售, 销管, 管]) expect(await 读底价提示(u, await 读项目(), org, prisma), u.name).toEqual({ 能填: u === 销售 });
    for (const u of [销管, 管]) expect((await 以(u, () => 存项目底价(u, 项目id, 1, 时(1)))).ok, u.name).toBe(false);
    expect(await 以(销售, () => 存项目底价(销售, 项目id, 0, 时(1)))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 存项目底价(销售, 项目id, 1, 时(1)))).toMatchObject({ ok: true, 变了: true });
    // 0 哪都不能存（E-1540 第 4 条）；赢单后填上就固定，删掉重来看没固定时的卡
    await prisma.entCommission.deleteMany({});
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "CNY" } });
    const p = await 读项目();
    for (const u of [销售, 销管, 管]) {
      const 卡 = await 读项目提成(u, p, [], org, (x) => x, prisma);
      // 底价 100000 × 2% + 溢价 20000 × 30%
      expect(卡, u.name).toMatchObject({ 口径: "底价", 项目底价: 100000, 预估: { 合计: 8000 }, 结算金额预估: null, 能填底价: u === 销售 });
      expect(卡, u.name).not.toHaveProperty("隐底价");
      expect(await 结算格of(u, org, p, (x) => x, true, prisma), u.name).toBeUndefined();
      expect(await 以(u, () => 项目结算可见(u as never, 项目id)), u.name).toEqual({ 金额: true, 底价: true });
    }
  });
});
