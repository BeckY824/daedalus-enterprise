/** 合并取建档更早那家（E-1050）：四项取值、预览红格与说明、合并留痕、撤回恢复 */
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
import { 合并预览, 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; role: string };
let 乙: 人;
let 市场: 人;
let 序 = 0;
const 现在 = Date.now();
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

const 读 = (id: string) => 看已删(() => raw.customer.findUniqueOrThrow({ where: { id }, include: { creator: true } }));

describe("四项取建档较早那家", () => {
  it("被并那家建档更早：创建人、渠道、触点、客户分配都取它；撤回换回原值；合并单记来源", async () => {
    const 渠道甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 渠道乙 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 渠道甲.id, channelOwnerId: 乙.id, touchpoint: "展会", assignWay: "自持", creator: { create: { userId: 乙.id } } });
    const b = await 客户({ createdAt: 早前(9), channelId: 渠道乙.id, channelOwnerId: 市场.id, touchpoint: "官网", assignWay: "非自持", creator: { create: { userId: 市场.id } } });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.并排.find((x) => x.格 === "客户分配")).toMatchObject({ 留下: "自持", 并掉: "非自持", 不同: true, 标红: true });
    expect(p.取早).toMatchObject({ 按: "并掉", 不同: ["创建人", "来源渠道", "渠道触点", "客户分配"] });
    expect(p.取早!.取.map((x) => x.值)).toEqual(["市场甲", "渠道乙", "官网", "非自持"]);
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await 读(a)).toMatchObject({ channelId: 渠道乙.id, channelOwnerId: 市场.id, touchpoint: "官网", assignWay: "非自持", creator: { userId: 市场.id } });
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } });
    expect(JSON.parse(单.detail).取早).toMatchObject({ 按: "并掉", 来源: { 创建人: "并掉", 来源渠道: "并掉", 渠道触点: "并掉", 客户分配: "并掉" } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 渠道甲.id, channelOwnerId: 乙.id, touchpoint: "展会", assignWay: "自持", creator: { userId: 乙.id } });
  });

  it("留下那家建档更早：四项都不动；只有客户分配不同也出说明、不要求勾选", async () => {
    const a = await 客户({ createdAt: 早前(9), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(1), assignWay: "非自持" });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.要勾选).toBe(false);
    expect(p.取早).toMatchObject({ 按: "留下", 不同: ["客户分配"] });
    expect(p.取早!.取).toEqual([{ 格: "客户分配", 值: "自持" }]);
    expect((await 执行合并(prisma, a, b, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "自持" });
  });

  it("合并后留下那家的值又被改过：撤回不覆盖，写进没还原", async () => {
    const a = await 客户({ createdAt: 早前(1), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(9), assignWay: "非自持" });
    const r = await 执行合并(prisma, a, b, 乙);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await raw.customer.update({ where: { id: a }, data: { assignWay: "出公海归您" } });
    const u = await 撤回合并(prisma, r.mergeId, 乙);
    expect(u.ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "出公海归您" });
  });

  it("更早那家是空的：不拿空盖有值的", async () => {
    const a = await 客户({ createdAt: 早前(1), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(9), assignWay: null });
    expect((await 执行合并(prisma, a, b, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "自持" });
  });
});
