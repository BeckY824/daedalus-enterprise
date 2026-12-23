/**
 * T-0960：系统收回（超时转走、沉睡进公海）之后，现有撤销入口都撤不掉它，收回次数不变。
 * 哪天某个入口放开了、能把系统收回整个撤掉，这里会红：那时要在同一事务里扣回那一次。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { getSetting, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 超时转出, 撤销自动分配 } from "@/app/(app)/leads/assign-actions";
import { 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 条线撤回转让, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 客户随线索 } from "@/lib/enterprise/reply-overdue";
import { 超时转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 回收事件key, 记回收, type 回收事件 } from "@/lib/enterprise/recycle-cap";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 甲: 人, 乙: 人;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 甲的次数 = async () => { invalidateSettingsCache(); return ((await getSetting<回收事件[]>(回收事件key)) ?? []).filter((e) => e.userId === 甲.id).length; };
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(北京时刻("2001-01-03 11:00"));
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  甲 = await 造人("jia", "SALES", "sales");
  乙 = await 造人("yi", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, [总管.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("系统收回撤不掉，次数不扣", () => {
  it("超时转走：撤销自动分配、撤销改负责人、条线撤回转让都不成，项目和客户留在接手人那里", async () => {
    const c = (await prisma.customer.create({ data: { name: "客户1", phone: "13900000001", salesOwnerId: 甲.id } })).id;
    const p = (await prisma.project.create({ data: { name: "项目1", customerId: c, ownerId: 甲.id, creatorId: 总管.id } })).id;
    const 转 = await 超时转出(超时转令牌, 系统操作人, p, 甲.id, [甲.id], "超时未跟进", new Date());
    expect(转).toMatchObject({ ok: true, 接手人Id: 乙.id });
    await 客户随线索(p, c, 甲.id, 乙.id);
    expect(await 归谁(c)).toBe(乙.id);
    expect(await 甲的次数()).toBe(1);

    for (const 谁 of [总管, 甲, 乙]) {
      expect((await 以(谁, () => 撤销自动分配(p, { 原: 甲.id, 待分配: null, 公海: null }))).ok).toBe(false);
      expect((await 以(谁, () => 撤销改负责人([{ id: c, 值: 甲.id }], 乙.id))).ok).toBe(false);
      expect((await 以(谁, () => 条线撤回转让(c, "撤回"))).ok).toBe(false);
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(乙.id);
    expect(await 归谁(c)).toBe(乙.id);
    expect(await 甲的次数()).toBe(1);
  });

  it("沉睡进公海（系统放的，没有放回人）：撤销放进公海不成，客户还在公海", async () => {
    const c = (await prisma.customer.create({ data: { name: "客户2", phone: "13900000002", salesOwnerId: 甲.id } })).id;
    await prisma.customerPool.create({ data: { customerId: c, userId: null, reason: "沉睡", at: new Date() } });
    await 记回收(甲.id, "沉睡", `sleep:${c}:1`);
    for (const 谁 of [总管, 甲]) expect((await 以(谁, () => 撤销公海("放进", [{ id: c, 值: 甲.id }]))).ok).toBe(false);
    expect(await prisma.customerPool.count({ where: { customerId: c } })).toBe(1);
    expect(await 甲的次数()).toBe(1);
  });
});
