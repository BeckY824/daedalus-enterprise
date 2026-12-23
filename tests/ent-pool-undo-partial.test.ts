/**
 * 撤销公海分配中途某一位抛错（T-0993）：接着撤后面的；已撤的照记日志、收回通知、刷新；提示写明剩几位，再点只撤剩下的。
 * 同一种错连着 3 位就停
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 坏: new Set<string>(), 试过: [] as string[], 刷新: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => { m.刷新++; }, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => m.user, getCurrentUser: async () => m.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/restore-count", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/restore-count")>();
  return { ...真, 重建公海时刻: async (...a: Parameters<typeof 真.重建公海时刻>) => {
    m.试过.push(a[1]);
    if (m.坏.has(a[1])) throw Object.assign(new Error("Transaction already closed"), { code: "P2028" });
    return 真.重建公海时刻(...a);
  } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 能再撤 } from "@/lib/confirm-result";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

let 甲 = "", 丙 = "";
const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return u.id;
};
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.坏.clear(); m.试过 = []; m.刷新 = 0;
  const 管 = await 造人("总管某", "ADMIN", "director");
  甲 = await 造人("销售甲某", "SALES", "sales");
  丙 = await 造人("销售丙某", "SALES", "sales");
  m.user = { ...m.user, id: 管, name: "总管某", role: "ADMIN" };
  忘掉企业版范围?.();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const 分 = async (n: number) => {
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) {
    const c = await prisma.customer.create({ data: { name: `客户${i}`, phone: "", salesOwnerId: 甲 } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 甲, reason: "手动" } });
    ids.push(c.id);
  }
  const r = await 分配公海(ids, 丙);
  if (!r.ok) throw new Error(r.error);
  m.刷新 = 0;
  const 原 = r.原负责人!;
  return { 原, 序: 原.map((x) => x.id), 撤: (这些: typeof 原) => 撤销公海("分配", 这些, r.带过来, r.给谁?.id, r.公海项目) };
};
const 通知 = () => prisma.entNotice.findMany({ where: { userId: 丙, kind: "分配" } });
const 撤销日志 = async () => (await prisma.auditLog.findMany({ where: { action: "assign", summary: { startsWith: "撤销了刚才的公海分配" } } }))
  .map((l) => (JSON.parse(l.detail ?? "{}") as { ids: string[] }).ids);

it("第 5 位抛错：其余照撤，日志、通知、刷新都做；再点只撤第 5 位", async () => {
  const { 原, 序, 撤 } = await 分(8);
  m.坏.add(序[4]);
  const 点 = 能再撤(原, 撤);
  const r = await 点();
  expect(r).toMatchObject({ ok: true, 提示: "已撤销 7 位；1 位没撤成，可以再点一次撤销", 有没撤成: true, 没撤完: [序[4]] });
  expect(await prisma.customerPool.count()).toBe(7);
  expect((await 撤销日志())[0].sort()).toEqual(序.filter((x) => x !== 序[4]).sort());
  expect(m.刷新).toBeGreaterThan(0);
  const 剩 = await 通知();
  expect(剩).toHaveLength(1);
  expect(剩[0]).toMatchObject({ title: "总管某 把公海里的客户分给你：客户5", link: `/customers/${序[4]}` });

  m.坏.clear(); m.试过 = [];
  const 又 = await (r as { 再撤: () => Promise<unknown> }).再撤();
  expect(又).toMatchObject({ ok: true, updated: 1 });
  expect(又).not.toHaveProperty("提示");
  expect(m.试过).toEqual([序[4]]);
  expect(await prisma.customerPool.count()).toBe(8);
  expect(await 撤销日志()).toHaveLength(2);
  expect(await 通知()).toHaveLength(0);
});

it("同一种错连着 3 位就停，后面的不再试，一并算没撤成", async () => {
  const { 原, 序, 撤 } = await 分(8);
  for (const id of 序.slice(2)) m.坏.add(id);
  const r = await 撤(原);
  expect(m.试过).toHaveLength(5);
  expect(r).toMatchObject({ ok: true, updated: 2, 提示: "已撤销 2 位；6 位没撤成，可以再点一次撤销" });
  expect(r.没撤完).toEqual(序.slice(2));
  expect(await 撤销日志()).toHaveLength(1);
});

it("没出错：不带提示，通知收回", async () => {
  const { 原, 撤 } = await 分(3);
  const r = await 撤(原);
  expect(r).toMatchObject({ ok: true, updated: 3, unchanged: 0 });
  expect(r).not.toHaveProperty("提示");
  expect(r).not.toHaveProperty("没撤完");
  expect(await 通知()).toHaveLength(0);
});
