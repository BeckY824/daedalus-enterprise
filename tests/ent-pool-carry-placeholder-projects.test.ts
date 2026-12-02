/**
 * 公海里挂占位账号的客户，名下项目也可能还挂占位账号：领取 / 分配公海时项目要跟着客户转，撤销要一起还原。
 * 对照：没有进公海记录的、项目挂真人的老场景行为不变。数据全部编造。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取, 撤销公海, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 数转走的项目 } from "@/lib/carry-over-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人;
let 甲: 人;
let 丙: 人;
let 占位: string;
let 序号 = 0;

const 造人 = async (key: string, name: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email, role: bizRole === "director" ? "ADMIN" : "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  return 以谁的身份(u.id, fn);
};
const 客户在公海 = async (记录: boolean, 负责人?: string) => {
  序号 += 1;
  const c = (await prisma.customer.create({
    data: { name: `客户${序号}`, phone: "", salesOwnerId: 负责人 ?? 占位, contacts: { create: { name: `联系人${序号}`, phone: `139${String(序号).padStart(8, "0")}`, isPrimary: true } } },
  })).id;
  await prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
  if (记录) await prisma.customerOwnerLog.create({ data: { customerId: c, fromOwnerId: 甲.id, toOwnerId: 占位, kind: "pool-release", userId: 甲.id } });
  return c;
};
const 建项目 = async (customerId: string, ownerId: string) => {
  序号 += 1;
  return (await prisma.project.create({ data: { name: `项目${序号}`, customerId, ownerId, creatorId: ownerId } })).id;
};
const 客户负责人 = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;
const 项目负责人 = async (p: string) => (await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId;
const 回执 = (r: Awaited<ReturnType<typeof 领取>>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管理", "director");
  甲 = await 造人("jia", "销售甲某", "sales");
  丙 = await 造人("bing", "销售丙某", "sales");
  占位 = await 无负责人占位Id(prisma);
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("公海客户挂占位账号、项目也挂占位账号", () => {
  it("领取：项目随客户转给领取人；撤销后客户和项目都还原", async () => {
    const c = await 客户在公海(true);
    const p = await 建项目(c, 占位);
    const 预 = await 数转走的项目([c], 丙.id);
    expect(预.项目数).toBe(1); // 预览和真转同口径，不重数
    expect(预.项目[0].负责人).toBeUndefined(); // 占位名下的不标「待分配」
    const r = 回执(await 以(丙, () => 领取([c])));
    expect(await 客户负责人(c)).toBe(丙.id);
    expect(await 项目负责人(p)).toBe(丙.id);
    await 以(丙, () => 撤销公海("领取", r.原负责人 ?? [], r.带过来, undefined, r.公海项目));
    expect(await 客户负责人(c)).toBe(占位);
    expect(await 项目负责人(p)).toBe(占位);
  });

  it("分配公海：项目随客户转给接手人；撤销后客户和项目都还原", async () => {
    const c = await 客户在公海(true);
    const p = await 建项目(c, 占位);
    const r = 回执(await 以(总管, () => 分配公海([c], 丙.id)));
    expect(await 客户负责人(c)).toBe(丙.id);
    expect(await 项目负责人(p)).toBe(丙.id);
    await 以(总管, () => 撤销公海("分配", r.原负责人 ?? [], r.带过来, 丙.id, r.公海项目));
    expect(await 客户负责人(c)).toBe(占位);
    expect(await 项目负责人(p)).toBe(占位);
  });

  it("项目挂进公海前的真人原负责人：照旧随客户转，撤销还回真人", async () => {
    const c = await 客户在公海(true);
    const p = await 建项目(c, 甲.id);
    const q = await 建项目(c, 占位);
    const r = 回执(await 以(丙, () => 领取([c])));
    expect(await 项目负责人(p)).toBe(丙.id);
    expect(await 项目负责人(q)).toBe(丙.id);
    await 以(丙, () => 撤销公海("领取", r.原负责人 ?? [], r.带过来, undefined, r.公海项目));
    expect(await 项目负责人(p)).toBe(甲.id);
    expect(await 项目负责人(q)).toBe(占位);
  });

  it("对照：没有进公海记录的占位客户，占位项目照旧随转", async () => {
    const c = await 客户在公海(false);
    const p = await 建项目(c, 占位);
    回执(await 以(丙, () => 领取([c])));
    expect(await 客户负责人(c)).toBe(丙.id);
    expect(await 项目负责人(p)).toBe(丙.id);
  });

  it("对照：同事项目不被误带（只带占位和原负责人的）", async () => {
    const c = await 客户在公海(true);
    const 同事 = await 建项目(c, 总管.id);
    回执(await 以(丙, () => 领取([c])));
    expect(await 项目负责人(同事)).toBe(总管.id);
  });

  it("占位邮箱常量与占位账号一致", async () => {
    expect((await prisma.user.findUniqueOrThrow({ where: { email: 无负责人占位邮箱 } })).id).toBe(占位);
  });
});
