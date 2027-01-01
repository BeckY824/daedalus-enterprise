/** T-1629 壬：标无效留一条记录，恢复时补上恢复时刻；整批回滚时一条都不留 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null }, 中途: null as null | ((tx: unknown) => Promise<void>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 读完会标名单、写标记之前插一脚：模拟其中一位刚被领走
vi.mock("@/lib/enterprise/invalid-attach-gate", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/invalid-attach-gate")>();
  return { ...m, 核无效原因附件: async (...a: Parameters<typeof m.核无效原因附件>) => { await mocks.中途?.(a[2]); return m.核无效原因附件(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 标无效客户, 恢复有效客户 } from "@/app/(app)/pool/actions";

const 以我 = <T,>(fn: () => Promise<T>): Promise<T> => 以谁的身份(mocks.user.id, fn);
const 记录 = (customerId: string) => prisma.entPoolInvalidLog.findMany({ where: { customerId }, orderBy: { at: "asc" } });
let 序 = 0;
const 公海客户 = async () => {
  序++;
  const c = await prisma.customer.create({ data: { name: `测试公海${序}`, phone: "", salesOwnerId: await 无负责人占位Id(prisma) } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  return c.id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(1_700_020_000_000) });
  mocks.中途 = null;
  const u = await prisma.user.create({ data: { email: "dir@x", name: "老板", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: u.id, name: u.name, email: u.email };
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("标无效留痕", () => {
  it("标、恢复、再标：两条都在，第一条有恢复时刻和人，第二条没有", async () => {
    const id = await 公海客户();
    expect(await 以我(() => 标无效客户([id], "联系方式无效"))).toMatchObject({ ok: true, updated: 1 });
    vi.setSystemTime(new Date(1_700_030_000_000));
    expect(await 以我(() => 恢复有效客户([id]))).toMatchObject({ ok: true, updated: 1 });
    vi.setSystemTime(new Date(1_700_040_000_000));
    expect(await 以我(() => 标无效客户([id], "需求不存在"))).toMatchObject({ ok: true, updated: 1 });
    const [一, 二, ...多] = await 记录(id);
    expect(多).toEqual([]);
    expect(一).toMatchObject({ at: new Date(1_700_020_000_000), byUserId: mocks.user.id, restoredAt: new Date(1_700_030_000_000), restoredById: mocks.user.id });
    expect(一.reason).toBe("联系方式无效");
    expect(二).toMatchObject({ at: new Date(1_700_040_000_000), restoredAt: null, restoredById: null });
  });

  it("批量标 3 位、1 位刚被领走：整批回滚，一条记录都不留", async () => {
    const ids = [await 公海客户(), await 公海客户(), await 公海客户()];
    mocks.中途 = async (tx) => { await (tx as typeof prisma).customerPool.delete({ where: { customerId: ids[1] } }); };
    const r = await 以我(() => 标无效客户(ids, "联系方式无效"));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("刚被别人处理") });
    expect(await prisma.entPoolInvalidLog.count()).toBe(0);
    expect(await prisma.customer.count({ where: { poolInvalidAt: { not: null } } })).toBe(0);
  });
});
