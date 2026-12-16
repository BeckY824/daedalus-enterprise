/**
 * T-0443 审后修：撤销后收回通知不能收错、不能吞、一批大了也收得回。
 *   1 收错：只收不早于被撤那次转让的通知（甲→丙、丙→丁、撤第二次，第一次的还在）
 *   2 吞通知：同一分钟 甲→丙、甲已读、撤、甲→丁，「改给了丁」要发出（键带新负责人）
 *   3 一批 20 位键被截断：最后一段按前缀比；短前缀不撞别的客户
 * 时钟：撤销时限用注入的 现在 / 自，不依赖真实日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 市场改分通知 } from "@/lib/enterprise/notice-sources";
import { 收回改负责人通知, 收回市场改分通知 } from "@/lib/enterprise/notice-recall";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;
let 丙: 人;
let 丁: 人;
let 市场: 人;
let 经理: 人;
let 序号 = 0;

const 造人 = async (key: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}), ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 当 = (u: 人) => { mocks.user = { ...u }; };
const 客户 = async (ownerId: string) => {
  序号 += 1;
  return (await prisma.customer.create({ data: { name: `客户${序号}`, phone: "", salesOwnerId: ownerId } })).id;
};
const 交接通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "交接" }, orderBy: { createdAt: "asc" } });
const 市场行 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "market-reassign:" } } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("boss", "总管某", "ADMIN", "director");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales");
  丙 = await 造人("bing", "销售丙某", "SALES", "sales");
  丁 = await 造人("ding", "销售丁某", "SALES", "sales");
  市场 = await 造人("mkt", "市场某", "SALES", "marketing_mgr");
  经理 = await 造人("mgr", "经理某", "MANAGER", "sales_mgr");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 经理.id } });
  忘掉企业版范围?.();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const 转 = async (ids: string[], 给: 人) => {
  当(总管);
  const r = await 以谁的身份(总管.id, () => assignSalesOwner(ids, 给.id, null, undefined, { 说明: "测试原因" }));
  if (!r.ok || !r.原值) throw new Error(r.ok ? "没有原值" : r.error);
  return r;
};
const 撤 = (r: Awaited<ReturnType<typeof 转>>, 接手: 人) => 以谁的身份(总管.id, () => 撤销改负责人(r.原值!, 接手.id, r.带过来));
const 市场改 = (ids: string[], 新: 人) => 以谁的身份(市场.id, () => 市场改分通知(市场, ids.map((customerId) => ({ 原: 甲.id, 新: 新.id, customerId })), { 原负责人另有通知: true }));

describe("1 收错：只收被撤那次转让的通知", () => {
  it("市场改分给上级的通知 在先，总管再转走又撤销：市场那条还在", async () => {
    const c = await 客户(甲.id);
    await 市场改([c], 丙);
    await prisma.customer.update({ where: { id: c }, data: { salesOwnerId: 丙.id } });
    expect((await 市场行()).map((x) => x.userId)).toEqual([经理.id]);
    const r = await 转([c], 丁);
    expect(await 撤(r, 丁)).toMatchObject({ ok: true, updated: 1 });
    expect((await 市场行()).map((x) => x.userId)).toEqual([经理.id]);
  });

  it("甲→丙、丙→丁，撤第二次：甲那条（第一次转让的）还在；丙那条（第二次的）收回", async () => {
    const c = await 客户(甲.id);
    await 转([c], 丙);
    const 二 = await 转([c], 丁);
    expect(await 交接通知(甲.id)).toHaveLength(1);
    expect(await 交接通知(丙.id)).toHaveLength(1);
    expect(await 撤(二, 丁)).toMatchObject({ ok: true, updated: 1 });
    expect(await 交接通知(甲.id)).toHaveLength(1);
    expect(await 交接通知(丙.id)).toHaveLength(0);
  });

  it("同一位原负责人同一批客户转了两次（甲→丙、撤、甲→丙 再撤）：第一次撤掉的那条不残留，第二次也收回", async () => {
    const c = await 客户(甲.id);
    const 一 = await 转([c], 丙);
    await 撤(一, 丙);
    const 二 = await 转([c], 丙);
    await 撤(二, 丙);
    expect(await 交接通知(甲.id)).toHaveLength(0);
  });

  it("收回函数：自 之前的不收（注入的时刻），自 之后的收", async () => {
    const c = await 客户(甲.id);
    await 转([c], 丙);
    const 行 = (await 交接通知(甲.id))[0];
    expect(await 收回改负责人通知(甲.id, [c], 丙.id, new Date(行.createdAt.getTime() + 1))).toBe(0);
    expect(await 收回改负责人通知(甲.id, [c], 丙.id, new Date(行.createdAt.getTime()))).toBe(1);
    await 市场改([c], 丙);
    const m = (await 市场行())[0];
    expect(await 收回市场改分通知([c], new Date(m.createdAt.getTime() + 1000), new Date(m.createdAt.getTime() + 1))).toBe(0);
    expect(await 收回市场改分通知([c], new Date(m.createdAt.getTime() + 1000), new Date(m.createdAt.getTime()))).toBe(1);
  });
});

describe("2 吞通知：同一分钟甲→丙、已读、撤、甲→丁", () => {
  it("「改给了丁」要发出", async () => {
    // 锚点取库里刚写的一行的时刻（不读真实今天）：当前分钟中间，撤销时限内；同一分钟里发两次
    const 锚 = (await prisma.customer.create({ data: { name: "锚", phone: "", salesOwnerId: 甲.id } })).createdAt.getTime();
    const 定 = Math.floor(锚 / 60000) * 60000 + 30000;
    vi.spyOn(Date, "now").mockReturnValue(定);
    const c = await 客户(甲.id);
    const r = await 转([c], 丙);
    await prisma.entNotice.updateMany({ where: { userId: 甲.id }, data: { readAt: new Date(定) } });
    expect(await 撤(r, 丙)).toMatchObject({ ok: true });
    await 转([c], 丁);
    expect((await 交接通知(甲.id)).map((x) => x.title).join("|")).toContain("销售丁某");
  });
});

describe("3 一批 20 位：键被截断也收得回", () => {
  const 一批 = async () => { const ids: string[] = []; for (let i = 0; i < 20; i++) ids.push(await 客户(甲.id)); return ids; };

  it("市场改分给上级的那条：20 位收得回", async () => {
    const ids = await 一批();
    await 市场改(ids, 丙);
    expect(await 市场行()).toHaveLength(1);
    expect((await 市场行())[0].dedupeKey!.split(":")[1].length).toBe(400); // 确实被截断了
    expect(await 收回市场改分通知(ids)).toBe(1);
  });

  it("撤销转让 20 位：改负责人那条也收回", async () => {
    const ids = await 一批();
    const r = await 转(ids, 丙);
    expect(await 交接通知(甲.id)).toHaveLength(1);
    expect(await 撤(r, 丙)).toMatchObject({ ok: true, updated: 20 });
    expect(await 交接通知(甲.id)).toHaveLength(0);
  });

  it("别的客户的截断键不被撞：另一批 20 位（不在这次撤销里）的那条不动", async () => {
    const ids = await 一批();
    const 别人 = await 一批();
    await 市场改(别人, 丙);
    expect(await 收回市场改分通知(ids)).toBe(0);
    expect(await 市场行()).toHaveLength(1);
  });

  it("截断的最后一段对得上这次撤销里的好几位（同一毫秒建的前缀相同）：照收；一位都对不上、前面有一位不在这次撤销里：不收", async () => {
    const 整 = Array.from({ length: 15 }, (_, i) => `id-${String(i).padStart(2, "0")}-${"x".repeat(19)}`);
    const 末 = ["zz-samems1" + "a".repeat(15), "zz-samems1" + "b".repeat(15)];
    const 键ids = [...整, 末[0]].join(",").slice(0, 400);
    expect(键ids.length).toBe(400);
    expect(末.every((x) => x.startsWith(键ids.split(",").pop()!))).toBe(true);
    await prisma.entNotice.create({ data: { userId: 经理.id, kind: "分配", title: "测试", dedupeKey: `market-reassign:${键ids}:${经理.id}:${丙.id}:1` } });
    expect(await 收回市场改分通知([...整, "别的"])).toBe(0);
    expect(await 收回市场改分通知([...整.slice(1), ...末])).toBe(0);
    expect(await 收回市场改分通知([...整, ...末])).toBe(1);
  });
});

describe("4 市场改分：同一分钟 甲→丙、上级已读、收回、甲→丁", () => {
  it("上级收得到「改分给了丁」", async () => {
    const 锚 = (await prisma.customer.create({ data: { name: "锚", phone: "", salesOwnerId: 甲.id } })).createdAt.getTime();
    const 定 = Math.floor(锚 / 60000) * 60000 + 30000;
    vi.spyOn(Date, "now").mockReturnValue(定);
    const c = await 客户(甲.id);
    await 市场改([c], 丙);
    await prisma.entNotice.updateMany({ where: { userId: 经理.id }, data: { readAt: new Date(定) } });
    await 市场改([c], 丁);
    expect((await 市场行()).map((x) => x.title).join("|")).toContain("销售丁某");
  });
});
