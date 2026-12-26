/**
 * 回款重复记（T-1215）：同项目、同一天、同币种、同金额再记，先回「已有哪一笔」，照记才写。
 * 页面动作、AI 回款卡走同一个判断；确认框那一步（问同款回款再记）单测。数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 记回款 } from "@/lib/project/payment-db";
import { 记回款 as 记回款动作 } from "@/app/(app)/projects/payment-actions";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { getBusiness } from "@/lib/business";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 问同款回款再记 } from "@/components/pay-dup-confirm";

let 乙: { id: string; role: string }, 项目id: string, 客户id: string;
const 一笔 = { paidAt: "2019-03-05", currency: "USD", amount: 1000 };
const 笔数 = () => prisma.entProjectPayment.count({ where: { projectId: 项目id } });
type 回 = { ok: boolean; error?: string; 同款?: { ids: string[]; 笔: string[] } };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = { id: (await prisma.user.create({ data: { email: "dup-yi", name: "编造销售乙", title: "", role: "SALES", password: "x" } })).id, role: "SALES" };
  mocks.user = { ...mocks.user, ...乙, name: "编造销售乙" };
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 乙.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("服务端判重复", () => {
  it("第二笔一样的：不写，回已有的那笔（谁记的、哪天、多少）；照记带上看过的 id 才写", async () => {
    expect(await 记回款(乙, 项目id, 一笔)).toMatchObject({ ok: true });
    const 二 = (await 记回款(乙, 项目id, 一笔)) as 回;
    expect(二.ok).toBe(false);
    expect(二.同款!.笔).toHaveLength(1);
    expect(二.同款!.笔[0]).toContain("编造销售乙");
    expect(二.同款!.笔[0]).toContain("2019-03-05");
    expect(二.同款!.笔[0]).toContain("1,000");
    expect(二.error).toContain("已经记过");
    expect(await 笔数()).toBe(1);
    expect(await 记回款(乙, 项目id, { ...一笔, 照记: 二.同款!.ids })).toMatchObject({ ok: true });
    expect(await 笔数()).toBe(2);
  });

  it("金额、日期、币种任一不同，或在别的项目：不问", async () => {
    await 记回款(乙, 项目id, 一笔);
    for (const 改 of [{ amount: 1000.01 }, { paidAt: "2019-03-06" }, { currency: "EUR" }]) expect(await 记回款(乙, 项目id, { ...一笔, ...改 })).toMatchObject({ ok: true });
    const 别 = (await prisma.project.create({ data: { name: "编造项目二", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    expect(await 记回款(乙, 别, 一笔)).toMatchObject({ ok: true });
  });

  it("两个人同时记同一笔：只写一笔，另一个被问", async () => {
    const 们 = (await Promise.all([记回款(乙, 项目id, 一笔), 记回款(乙, 项目id, 一笔)])) as 回[];
    expect(们.map((x) => x.ok).sort()).toEqual([false, true]);
    expect(们.find((x) => !x.ok)!.同款!.ids).toHaveLength(1);
    expect(await 笔数()).toBe(1);
  });

  it("「照记」连点两下（或别人也照记了）：之后多出来的那笔没看过，再问", async () => {
    await 记回款(乙, 项目id, 一笔);
    const 问 = (await 记回款(乙, 项目id, 一笔)) as 回;
    const 们 = (await Promise.all([1, 2].map(() => 记回款(乙, 项目id, { ...一笔, 照记: 问.同款!.ids })))) as 回[];
    expect(们.map((x) => x.ok).sort()).toEqual([false, true]);
    expect(们.find((x) => !x.ok)!.同款!.ids).toHaveLength(2);
    expect(await 笔数()).toBe(2);
  });

  it("页面动作带回同款；AI 回款卡同一个判断，带照记才写", async () => {
    expect(await 记回款动作(项目id, 一笔)).toMatchObject({ ok: true });
    expect(await 记回款动作(项目id, 一笔)).toMatchObject({ ok: false, 同款: { ids: [expect.any(String)] } });
    const 卡 = { kind: "payment_add" as const, targetId: 项目id, targetName: "编造项目", customerId: 客户id, customerName: "编造客户", reason: "编造理由", paidAt: 一笔.paidAt, currency: "USD", amount: 1000 };
    const b = await getBusiness();
    const 出 = (await 做项目卡(卡 as Parameters<typeof 做项目卡>[0], mocks.user, b)) as 回;
    expect(出).toMatchObject({ ok: false, 同款: { ids: [expect.any(String)] } });
    expect(出.error).toContain("编造销售乙");
    expect(await 笔数()).toBe(1);
    expect(await 做项目卡(卡 as Parameters<typeof 做项目卡>[0], mocks.user, b, { 照记回款: 出.同款!.ids })).toMatchObject({ ok: true });
    expect(await 笔数()).toBe(2);
  });
});

describe("首页确认这一条链", () => {
  it("applyProposal：撞了先问；照记回款一路带到卡里才写", async () => {
    expect(await 记回款动作(项目id, 一笔)).toMatchObject({ ok: true });
    const 卡 = { kind: "payment_add" as const, targetId: 项目id, targetName: "编造项目", customerId: 客户id, customerName: "编造客户", reason: "编造理由", paidAt: 一笔.paidAt, currency: "USD", amount: 1000 };
    const 出 = (await applyProposal(卡 as Parameters<typeof applyProposal>[0])) as 回;
    expect(出).toMatchObject({ ok: false, 同款: { ids: [expect.any(String)] } });
    expect(await 笔数()).toBe(1);
    expect(await applyProposal(卡 as Parameters<typeof applyProposal>[0], { 照记回款: 出.同款!.ids })).toMatchObject({ ok: true });
    expect(await 笔数()).toBe(2);
  });
});

describe("确认框那一步", () => {
  const 撞 = (ids: string[]) => ({ ok: false, 同款: { ids, 笔: ids.map((i) => `第 ${i} 笔`) } });
  it("没撞不问；撞了选不记 = 只调一次、回 null；照记带着看过的 id；又多出一笔再问", async () => {
    const 问 = vi.fn(async () => true);
    expect(await 问同款回款再记(问, async () => ({ ok: true }))).toEqual({ ok: true });
    expect(问).not.toHaveBeenCalled();

    const 做 = vi.fn(async (_?: string[]) => 撞(["a"]));
    expect(await 问同款回款再记(vi.fn(async () => false), 做)).toBeNull();
    expect(做).toHaveBeenCalledTimes(1);

    const 序 = [撞(["a"]), 撞(["a", "b"]), { ok: true }];
    const 做2 = vi.fn(async (_?: string[]) => 序.shift()!);
    expect(await 问同款回款再记(问, 做2)).toEqual({ ok: true });
    expect(做2.mock.calls.map((c) => c[0])).toEqual([undefined, ["a"], ["a", "b"]]);
    expect(问).toHaveBeenCalledTimes(2);
  });
});
