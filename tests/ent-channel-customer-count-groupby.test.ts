/**
 * 渠道页「挂客户数」改库里分组（1214A 渠道提速前半）：和原来「逐行读出来在内存里数」的写法逐渠道对账。数据全是编的。
 * 覆盖：来源 = 归属同一渠道只算一位、只有来源、只有归属、两者不同、都空（不计）、已删客户不计；
 * 六个业务角色看的人各取一遍，数一模一样（客户数不按看的人限定）。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读客户数们 } from "@/packs/channels/lib/channel-stats-db";
import { 看全部 } from "@/lib/team-scope";

/** 改前的写法（原样保留当对照）：把来源 / 归属不为空的客户逐行读出来，在内存里数 */
async function 旧写法(): Promise<Map<string, number>> {
  const 挂客户 = await 看全部(() => prisma.customer.findMany({
    where: { OR: [{ channelId: { not: null } }, { attributionChannelId: { not: null } }] },
    select: { channelId: true, attributionChannelId: true },
  }));
  const 数 = new Map<string, number>();
  for (const c of 挂客户) for (const id of new Set([c.channelId, c.attributionChannelId])) if (id) 数.set(id, (数.get(id) ?? 0) + 1);
  return 数;
}
const 排 = (m: Map<string, number>) => [...m].sort((a, b) => a[0].localeCompare(b[0]));

const 角色们 = ["sales", "sales_mgr", "director", "channel_ops", "marketing_mgr", "admin"] as const;
const 人们: Record<string, string> = {};
let 甲: string, 乙: string, 丙: string;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  for (const r of 角色们) {
    const u = await prisma.user.create({ data: { email: `${r}@x`, name: r, title: "", role: r === "admin" ? "ADMIN" : "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: r } });
    人们[r] = u.id;
  }
  const 渠运 = 人们.channel_ops;
  const 建渠道 = async (name: string) => (await prisma.channel.create({ data: { name, attr: "公域引流", platform: "抖音", channelOwnerId: 渠运 } })).id;
  [甲, 乙, 丙] = [await 建渠道("编造渠道甲"), await 建渠道("编造渠道乙"), await 建渠道("编造渠道丙")];
  const 客 = (i: number, d: { channelId?: string; attributionChannelId?: string; deletedAt?: Date }) =>
    prisma.customer.create({ data: { name: `编造客户${i}`, phone: `1390000${String(1000 + i)}`, salesOwnerId: 人们.sales, ...d } });
  await 客(1, { channelId: 甲, attributionChannelId: 甲 }); // 同一渠道：甲 +1（不是 +2）
  await 客(2, { channelId: 甲 }); // 只有来源
  await 客(3, { attributionChannelId: 乙 }); // 只有归属
  await 客(4, { channelId: 甲, attributionChannelId: 乙 }); // 两者不同：甲 +1、乙 +1
  await 客(5, {}); // 都空：不计
  await 客(6, { channelId: 乙, attributionChannelId: 乙 });
  await 客(7, { channelId: 甲, deletedAt: new Date(0) }); // 已删：不计
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("挂客户数：库里分组 = 原来逐行数", () => {
  it("每个渠道的数和旧写法逐个相等，并且数得对", async () => {
    const 新 = await 读客户数们();
    expect(排(新)).toEqual(排(await 旧写法()));
    expect(新.get(甲)).toBe(3); // 客户 1、2、4
    expect(新.get(乙)).toBe(3); // 客户 3、4、6
    expect(新.get(丙) ?? 0).toBe(0);
  });

  for (const r of 角色们) {
    it(`${r} 看的人取一遍，数不变（不按看的人限定）`, async () => {
      const 参 = await 旧写法();
      忘掉企业版范围();
      const 新 = await 以谁的身份(人们[r], () => 读客户数们());
      expect(排(新)).toEqual(排(参));
    });
  }
});
