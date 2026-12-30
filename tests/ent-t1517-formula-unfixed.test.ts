/**
 * T-1517：改完提成公式，名下还有「已确认结算、提成没固定」的单要告诉财务。
 * 数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 看不到: new Set<string>(), user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 「看的人看不到其中一张」：照真的圈，再从里面拿掉点名的单
vi.mock("@/packs/finance/lib/agent/commission-unfixed", async (原) => {
  const 真 = await 原<typeof import("@/packs/finance/lib/agent/commission-unfixed")>();
  return { ...真, 钱表收到项目: async (...a: Parameters<typeof 真.钱表收到项目>) => { const r = await 真.钱表收到项目(...a); return { ...r, 看得到提成: r.看得到提成.filter((id) => !mocks.看不到.has(id)) }; } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import type { 公式, 公式项id } from "@/packs/finance/lib/commission-formula";
import { 公式没固定名单, 存提成公式 } from "@/packs/finance/ui/projects/commission-formula-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人;
let pid = "", 客户id = "", 费 = "", 密费 = "";
const 时 = (分: number) => new Date(1_700_013_600_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 比例键 = "entCommissionRatesByUser", 公式键 = "entCommissionFormulaByUser";
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => {
  const value = JSON.stringify(v);
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
};
const 项 = (id = pid) => prisma.project.findUniqueOrThrow({ where: { id } });

type 简 = [比例: number, ...项们: string[]];
/** 「-居间费」= 减；不带号 = 加 */
const 式 = (行们: 简[], 下限: number | null = null, 上限: number | null = null): 公式 => ({
  行: 行们.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限, 上限,
});
const 选公式 = async (f: 公式, 别: Record<string, unknown> = {}, 版本 = 1) => { await 写(比例键, { [甲.id]: { 口径: "公式", ...别 } }); await 写(公式键, { [甲.id]: { 版本, ...f } }); };

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  乙 = await 造人("s2", "测试乙", "SALES", "sales");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } })).id;
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", brokerFee: 5000, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  费 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

const 已确认 = { settleStatus: "已确认", settleConfirmedAt: 时(1), settleAmount: 100000, settleCurrency: "CNY" };
const 带美元费 = () => 式([[10, "结算金额", `-费用:${费}`]]);
/** 一张已确认、费用记的美元（人民币结算）→ 公式算不出、固定不了 */
async function 卡住的单(名: string, ownerId = 甲.id) {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId, creatorId: ownerId, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", ...已确认 } });
  await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: p.id, amount: 10, currency: "USD" } });
  return p.id;
}
const 名单 = (u: 人, uid = 甲.id) => 以(u, () => 公式没固定名单(uid));
const 单 = async (u: 人, uid?: string) => { const r = await 名单(u, uid); if (!r.ok) throw new Error(r.error); return r.单; };

describe("公式没固定名单", () => {
  beforeEach(() => mocks.看不到.clear());

  it("0 张没固定：没有名单", async () => {
    await 选公式(带美元费());
    expect(await 单(财务)).toBeNull();
  });

  it("2 张：财务、系统管理员都看得到，写原因和怎么办，话里不带导入", async () => {
    await 选公式(带美元费());
    const a = await 卡住的单("编造订单二"), b = await 卡住的单("编造订单三");
    for (const u of [财务, 管]) {
      const r = (await 单(u))!;
      expect(r.共).toBe(2);
      expect(r.们.map((x) => x.编号).sort()).toEqual([a, b].sort());
      for (const x of r.们) { expect(x.原因).not.toContain("导入"); expect(x.原因).toContain("USD"); }
    }
  });

  it("看的人看不到其中一张：不列、不算数、不露名字", async () => {
    await 选公式(带美元费());
    await 卡住的单("编造订单二"); mocks.看不到.add(await 卡住的单("编造订单三"));
    const r = (await 单(财务))!;
    expect([r.共, r.们.map((x) => x.项目)]).toEqual([1, ["编造订单二"]]);
  });

  it("保存时补固定了 1 张、还剩 1 张", async () => {
    await prisma.project.update({ where: { id: pid }, data: 已确认 });
    const 剩 = await 卡住的单("编造订单二");
    const r = await 以(财务, () => 存提成公式({ [甲.id]: { 公式: 带美元费(), 看到的: { 版本: null, 口径: "底价" } } }));
    expect(r).toEqual({ ok: true, 变了: true, 补固定: 1 });
    const 后 = (await 单(财务))!;
    expect([后.共, 后.们[0].编号]).toEqual([1, 剩]);
  });

  it("只数他当负责人的单：同一单多人分成只算一次，只是组员的人名下不算", async () => {
    await 选公式(带美元费());
    const a = await 卡住的单("编造订单二");
    await prisma.projectMember.create({ data: { projectId: a, userId: 乙.id, inviteStatus: "JOINED" } });
    expect((await 单(财务))!.共).toBe(1);
    expect(await 单(财务, 乙.id)).toBeNull();
  });

  it("超过 20 张也一次列全（这一句只出一次，截掉的没处再看）", async () => {
    await 选公式(带美元费());
    for (let i = 0; i < 21; i++) await 卡住的单(`编造订单-${i}`);
    const r = (await 单(财务))!;
    expect([r.共, r.们.length]).toEqual([21, 21]);
  });

  it("不能配提成比例的人调不到", async () => {
    await 选公式(带美元费());
    await 卡住的单("编造订单二");
    for (const u of [甲, 销管]) expect(await 名单(u)).toMatchObject({ ok: false });
  });
});
