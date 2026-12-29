/**
 * 撤销公海分配中途某一位抛错（T-0993）：接着撤后面的；已撤的照记日志、收回通知、刷新；提示写明剩几位，再点只撤剩下的。
 * 同一种错连着 3 位就停
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/enterprise/cust-status-undo", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/cust-status-undo")>();
  return { ...真, 项目痕原状态: async (...a: Parameters<typeof 真.项目痕原状态>) => {
    if (a[1].some((id) => m.坏.has(id))) throw Object.assign(new Error("Transaction already closed"), { code: "P2028" });
    return 真.项目痕原状态(...a);
  } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 分配公海, 撤销公海, 放进公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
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

it("T-1550 接手人已读、撤一半出错：先撤成的说一声，再点撤完的也说一声，各一条", async () => {
  const { 原, 序, 撤 } = await 分(2);
  await prisma.entNotice.updateMany({ where: { userId: 丙 }, data: { readAt: new Date(1_000_000_000_000) } });
  m.坏.add(序[1]);
  const 一 = await 能再撤(原, 撤)();
  const 撤了的 = async () => (await 通知()).filter((n) => n.dedupeKey?.startsWith("pool-assign-undone:")).map((n) => n.title);
  const 话 = async (id: string) => `总管某 撤销了分配，客户「${(await prisma.customer.findUniqueOrThrow({ where: { id } })).name}」已回公海，不用跟了`;
  expect(await 撤了的()).toEqual([await 话(序[0])]);
  m.坏.clear();
  await (一 as { 再撤: () => Promise<unknown> }).再撤();
  expect((await 撤了的()).sort()).toEqual([await 话(序[0]), await 话(序[1])].sort());
  expect((await 通知()).filter((n) => n.readAt)).toHaveLength(1);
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

const 挂移交 = (customerId: string) => prisma.entHandover.create({
  data: { kind: "转让", fromUserId: 丙, toUserId: 甲, byUserId: 丙, customerIds: JSON.stringify([customerId]), counts: JSON.stringify({ 客户: 1 }) },
});

it("出错的混着已转走、刚撤回、移交没了结的：通知只列还在他名下的；再点一次撤完，移交没了结那位还在他名下，通知留着只列他", async () => {
  const { 原, 序, 撤 } = await 分(5);
  const [, 出错, 转走, 撤回过, 移交中] = 序;
  expect(await 撤(原.filter((x) => x.id === 撤回过))).toMatchObject({ ok: true, updated: 1 });
  await prisma.customer.update({ where: { id: 转走 }, data: { salesOwnerId: 甲 } });
  await 挂移交(移交中);
  m.坏.add(出错);
  const r = await 能再撤(原, 撤)();
  expect(r).toMatchObject({ ok: true, updated: 1, 有没撤成: true, 没撤完: [出错] });
  const 剩 = await 通知();
  expect(剩).toHaveLength(1);
  expect(剩[0]).toMatchObject({ title: "总管某 把公海里 2 个客户分给你", body: "客户2、客户5", link: "/customers" });

  m.坏.clear();
  expect(await (r as { 再撤: () => Promise<unknown> }).再撤()).toMatchObject({ ok: true, updated: 1 });
  const 末 = await 通知();
  expect(末).toHaveLength(1);
  expect(末[0]).toMatchObject({ title: "总管某 把公海里的客户分给你：客户5", body: "", link: `/customers/${移交中}` });
});

it("连着两次没撤完：移交没了结那位一直列着；他也转走后再点，通知收回", async () => {
  const { 原, 序, 撤 } = await 分(3);
  await 挂移交(序[2]);
  m.坏.add(序[0]); m.坏.add(序[1]);
  const 一 = await 能再撤(原, 撤)();
  m.坏.delete(序[0]);
  const 二 = await (一 as { 再撤: () => Promise<unknown> }).再撤();
  expect(二).toMatchObject({ ok: true, updated: 1, 没撤完: [序[1]] });
  expect((await 通知())[0]).toMatchObject({ title: "总管某 把公海里 2 个客户分给你", body: "客户2、客户3" });
  m.坏.clear();
  await prisma.customer.update({ where: { id: 序[2] }, data: { salesOwnerId: 甲 } });
  expect(await (二 as { 再撤: () => Promise<unknown> }).再撤()).toMatchObject({ ok: true, updated: 1 });
  expect(await 通知()).toHaveLength(0);
});

it("一位都没撤成也认得出：再点之前出错那位被转走了，通知只列移交没了结那位", async () => {
  const { 原, 序, 撤 } = await 分(2);
  await 挂移交(序[1]);
  m.坏.add(序[0]);
  const r = await 能再撤(原, 撤)();
  expect(r).toMatchObject({ ok: false, 没撤完: [序[0]] });
  expect((await 通知())[0]).toMatchObject({ title: "总管某 把公海里 2 个客户分给你" });
  m.坏.clear();
  await prisma.customer.update({ where: { id: 序[0] }, data: { salesOwnerId: 甲 } });
  expect(await (r as { 再撤: () => Promise<unknown> }).再撤()).toMatchObject({ ok: false });
  const 末 = await 通知();
  expect(末).toHaveLength(1);
  expect(末[0]).toMatchObject({ title: "总管某 把公海里的客户分给你：客户2", link: `/customers/${序[1]}` });
});

describe("公海页撤项目", () => {
  const 开项目模式 = async () => {
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    await prisma.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  };
  const 建 = async (i: number, 项目名们: string[]) => {
    const c = (await prisma.customer.create({ data: { name: `客户${i}`, phone: `1390000000${i}`, salesOwnerId: 甲, bizLine: "内贸" } })).id;
    await prisma.contact.create({ data: { customerId: c, name: `联系人${i}`, phone: `1380000000${i}`, isPrimary: true } });
    const 项目: string[] = [];
    for (const name of 项目名们) 项目.push((await prisma.project.create({ data: { name, customerId: c, ownerId: 甲, creatorId: 甲 } })).id);
    return { c, 项目 };
  };
  const 在公海 = async (id: string) => !!(await prisma.project.findUniqueOrThrow({ where: { id } })).pooledAt;

  it("项目自己出错：别的照撤、通知只剩出错那个；再点只撤它，通知收回", async () => {
    await 开项目模式();
    const 们 = [await 建(1, ["项目一"]), await 建(2, ["项目二"])].map((x) => x.项目[0]);
    await prisma.project.updateMany({ where: { id: { in: 们 } }, data: { pooledAt: (await prisma.user.findFirstOrThrow({ select: { createdAt: true } })).createdAt } });
    const r = await 分配公海项目(们, 丙);
    if (!r.ok) throw new Error(r.error);
    expect(r.分到).toHaveLength(2);
    m.坏.add(们[1]);
    const 一 = await 撤销公海项目("分配", 们, 丙, r.整包);
    expect(一).toMatchObject({ ok: true, updated: 1, 有没撤成: true, 没撤完: { 项目: [们[1]], 客户: [] }, 提示: "已撤销 1 个项目；1 个项目没撤成，可以再点一次撤销" });
    expect([await 在公海(们[0]), await 在公海(们[1])]).toEqual([true, false]);
    const 剩 = await 通知();
    expect(剩).toHaveLength(1);
    expect(剩[0]).toMatchObject({ title: "总管某 把公海里的项目分给你：项目二", body: "", link: `/projects/${们[1]}` });
    m.坏.clear();
    expect(await 撤销公海项目("分配", [们[1]], 丙, r.整包)).toMatchObject({ ok: true, updated: 1 });
    expect(await 在公海(们[1])).toBe(true);
    expect(await 通知()).toHaveLength(0);
  });

  it("T-1550 分项目：接手人已读、撤一半出错，两次各说一声", async () => {
    await 开项目模式();
    const 们 = [await 建(1, ["项目一"]), await 建(2, ["项目二"])].map((x) => x.项目[0]);
    await prisma.project.updateMany({ where: { id: { in: 们 } }, data: { pooledAt: new Date(1_000_000_000_000) } });
    const r = await 分配公海项目(们, 丙);
    if (!r.ok) throw new Error(r.error);
    await prisma.entNotice.updateMany({ where: { userId: 丙 }, data: { readAt: new Date(1_000_000_000_000) } });
    m.坏.add(们[1]);
    const 撤了几条 = async () => (await 通知()).filter((n) => n.dedupeKey?.startsWith("pool-assign-undone:project") || n.title.includes("撤销了分配")).length;
    await 撤销公海项目("分配", 们, 丙, r.整包);
    expect(await 撤了几条()).toBe(1);
    m.坏.clear();
    await 撤销公海项目("分配", [们[1]], 丙);
    expect(await 撤了几条()).toBe(2);
  });
  it("整包里一位客户出错、一位移交没了结：正文留着「也一起给你了」；随客户没撤不重复数；整包再点后通知只列移交没了结那位的", async () => {
    await 开项目模式();
    const 位 = [await 建(1, ["甲一", "乙一"]), await 建(2, ["甲二", "乙二"]), await 建(3, ["甲三", "乙三"])];
    const 管 = m.user;
    m.user = { ...m.user, id: 甲, name: "销售甲某", role: "SALES" };
    const [原因] = await 退回原因选项();
    expect(await 放进公海(位.map((x) => x.c), 原因)).toMatchObject({ ok: true, updated: 3 });
    m.user = 管;
    忘掉企业版范围();
    const 点的 = 位.map((x) => x.项目[0]);
    const r = await 分配公海项目(点的, 丙);
    if (!r.ok) throw new Error(r.error);
    expect(r.整包?.原).toHaveLength(3);
    expect((await 通知())[0].body).toBe("甲一、甲二、甲三。3 位客户也一起给你了。名下 3 个公海里的项目也一起给你了。");
    m.坏.add(位[1].c);
    await 挂移交(位[2].c);
    const 一 = await 撤销公海项目("分配", 点的, 丙, r.整包);
    expect(一).toMatchObject({ ok: true, updated: 1, 没撤完: { 项目: [点的[1]], 客户: [位[1].c] }, 随客户没撤: 1 });
    const 剩 = await 通知();
    expect(剩).toHaveLength(1);
    expect(剩[0]).toMatchObject({ title: "总管某 把公海里 2 个项目分给你", body: "甲二、甲三。2 位客户也一起给你了。名下 2 个公海里的项目也一起给你了。" });
    m.坏.clear();
    const 二 = await 撤销公海项目("分配", [点的[1]], 丙, { ...r.整包!, 原: r.整包!.原.filter((x) => x.id === 位[1].c) });
    expect(二).toMatchObject({ ok: true, updated: 1 });
    expect(await Promise.all(位[1].项目.map(在公海))).toEqual([true, true]);
    const 末 = await 通知();
    expect(末).toHaveLength(1);
    expect(末[0]).toMatchObject({ title: "总管某 把公海里的项目分给你：甲三", body: "客户也一起给你了。名下 1 个公海里的项目也一起给你了。", link: `/projects/${点的[2]}` });
  });
});
