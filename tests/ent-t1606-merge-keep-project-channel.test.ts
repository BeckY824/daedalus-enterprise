/** T-1606：合并取了较早那家的来源时，留下那家没填渠道的老项目记住原渠道，不跟着换 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";

type 人 = { id: string; name: string; role: string };
let 乙: 人;
let 市场: 人;
let 序 = 0;
const 现在 = 1_800_000_000_000; // 固定时间戳，只用于排先后
const 早前 = (天: number) => new Date(现在 - 天 * 86_400_000);

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(补: Record<string, unknown> = {}) {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: 乙.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } }, ...补 },
  })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = await 造人("yi", "乙", "SALES");
  市场 = await 造人("mk", "市场甲", "SALES");
  await raw.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 市场.id, bizRole: "market" }] });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 渠道 = async (name: string) => (await raw.channel.create({ data: { name, channelOwnerId: 乙.id } })).id;
const 项目 = async (customerId: string, 补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 乙.id, creatorId: 乙.id, currency: "CNY", phase: "订单", amount: 100, ...补 } })).id;
const 渠道号 = async (id: string) => (await 看已删(() => raw.project.findUniqueOrThrow({ where: { id }, select: { channelId: true } }))).channelId;
async function 数(ids: string[]) {
  const 统 = await 读渠道统计(ids.map((id) => ({ id, createdAt: 早前(3650), endDate: null })), 早前(0));
  return ids.map((id) => [统[id].关联订单, 统[id].累计成交.map((x) => x.合计).reduce((s, n) => s + n, 0)]);
}
async function 合并(a: string, b: string) {
  const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.mergeId;
}
/** A 来源一、B 来源二（触点 = B 只填触点没有来源）；默认 B 建档更早 */
async function 两家(选: { A来源?: boolean; B只有触点?: boolean; A更早?: boolean } = {}) {
  const 一 = await 渠道("渠道一");
  const 二 = await 渠道("渠道二");
  const a = await 客户({ createdAt: 早前(选.A更早 ? 9 : 1), channelId: 选.A来源 === false ? null : 一 });
  const b = await 客户({ createdAt: 早前(5), ...(选.B只有触点 ? { touchpoint: "展会" } : { channelId: 二 }) });
  return { 一, 二, a, b };
}

describe("合并取较早那家的来源：留下那家的老项目不换渠道", () => {
  it("A 的项目（含回收站里的）记渠道一，两个渠道的数不变；撤回清掉", async () => {
    const { 一, 二, a, b } = await 两家();
    const p = await 项目(a);
    const 删的 = await 项目(a, { deletedAt: 早前(0) });
    const q = await 项目(b);
    const 前 = await 数([一, 二]);
    expect(前).toEqual([[1, 100], [1, 100]]);
    const id = await 合并(a, b);
    expect([await 渠道号(p), await 渠道号(删的), await 渠道号(q)]).toEqual([一, 一, 二]);
    expect(await 数([一, 二])).toEqual(前);
    expect((await 撤回合并(prisma, id, 乙)).ok).toBe(true);
    expect([await 渠道号(p), await 渠道号(删的), await 渠道号(q)]).toEqual([null, null, null]);
    expect(await 数([一, 二])).toEqual(前);
  });

  it("B 只有触点没有来源：A 的项目仍算渠道一；B 没填渠道的项目不补成渠道一", async () => {
    const { 一, a, b } = await 两家({ B只有触点: true });
    const p = await 项目(a);
    const q = await 项目(b);
    await 合并(a, b);
    expect([await 渠道号(p), await 渠道号(q)]).toEqual([一, null]);
    expect(await 数([一])).toEqual([[1, 100]]);
  });

  it("合并后人改过项目渠道，撤回时留着", async () => {
    const { a, b } = await 两家();
    const p = await 项目(a);
    const id = await 合并(a, b);
    const 三 = await 渠道("渠道三");
    await raw.project.update({ where: { id: p }, data: { channelId: 三 } });
    expect((await 撤回合并(prisma, id, 乙)).ok).toBe(true);
    expect(await 渠道号(p)).toBe(三);
  });

  it("合并后有人改过客户触点，来源不还原：撤回后项目仍算渠道一", async () => {
    const { 一, 二, a, b } = await 两家();
    const p = await 项目(a);
    const 前 = await 数([一, 二]);
    const id = await 合并(a, b);
    await raw.customer.update({ where: { id: a }, data: { touchpoint: "展会" } });
    expect((await 撤回合并(prisma, id, 乙)).ok).toBe(true);
    expect(await 渠道号(p)).toBe(一);
    expect(await 数([一, 二])).toEqual(前);
  });

  it("先并乙、再并更早的丙，先撤乙那次：项目仍算渠道一", async () => {
    const { 一, a, b } = await 两家();
    const 三 = await 渠道("渠道三");
    const c = await 客户({ createdAt: 早前(8), channelId: 三 });
    const p = await 项目(a);
    const 头一次 = await 合并(a, b);
    await 合并(a, c);
    const r = await 撤回合并(prisma, 头一次, 乙);
    if (r.ok) expect(await 渠道号(p)).toBe(一);
    expect(await 数([一, 三])).toEqual([[1, 100], [0, 0]]);
  });

  it.each([["A 建档更早", { A更早: true }], ["A 没有来源", { A来源: false }]])("%s：什么都不补", async (_n, 选) => {
    const { a, b } = await 两家(选);
    const p = await 项目(a);
    await 合并(a, b);
    expect(await 渠道号(p)).toBeNull();
  });

  it("A 的项目原始客户是 B（明细里已有行）：并进同一行，撤回两样都还原", async () => {
    const { 一, a, b } = await 两家();
    const p = await 项目(a, { repeatOfCustomerId: b });
    const id = await 合并(a, b);
    expect(await 渠道号(p)).toBe(一);
    const 明 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id } })).detail);
    expect(明.项目).toEqual([expect.objectContaining({ id: p, 挪客户: false, 补来源: 一 })]);
    expect((await 撤回合并(prisma, id, 乙)).ok).toBe(true);
    expect(await raw.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ customerId: a, channelId: null, repeatOfCustomerId: b });
  });
});
