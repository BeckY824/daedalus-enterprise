/** T-1176 戊：客户详情页头的认领评级小标；领取记录带领取那一刻的级和分（只给上级链 / 条线总管理 / 系统管理员） */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import { 代某人跑 } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 公海评级开关key } from "@/lib/enterprise/pool-rating-db";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 换负责人一句, type 换负责人记录 } from "@/lib/owner-log";
import { 记换负责人 } from "@/lib/owner-log-db";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 客户历史页, 看得到的客户 } from "@/app/(app)/customers/[id]/history-data";

type 人 = typeof mocks.user;
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸", ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 代某人跑(u, () => 以谁的身份(u.id, fn)); }; // 代某人跑：页面里一把动态 import 偶尔拿到没换掉的真 auth，真的那份也得认出这个人
type 页props = { 认领评级?: { 级: string; 分: number }; 换负责人记录: 换负责人记录[] };
const 页 = async (u: 人, id: string) =>
  ((await 以(u, () => CustomerPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never))) as ReactElement<页props>).props;
const 历史 = async (u: 人, id: string) => {
  const r = await 以(u, async () => 客户历史页(u as never, (await 看得到的客户(id))!, "负责人", [], (p) => p));
  return JSON.stringify(r);
};

let 组长: 人, 业务: 人, 占位: string;
const 开 = () => setSetting(公海评级开关key, true);
let 序 = 0;
async function 客户(名: string, 评: [string, number] | null, 进池: boolean) {
  const c = await prisma.customer.create({ data: { name: 名, phone: `1320000${String(++序).padStart(4, "0")}`, bizLine: "内贸", salesOwnerId: 进池 ? 占位 : 业务.id } });
  if (进池) await prisma.customerPool.create({ data: { customerId: c.id } });
  if (评) await prisma.customerPoolRating.create({ data: { customerId: c.id, grade: 评[0], score: 评[1], basis: "[]", reason: "", version: "t", at: new Date(0) } });
  return c.id;
}
/** 从公海领走：换负责人和记下评级在同一个事务里（和领取动作同一个函数） */
async function 领走(id: string) {
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({ where: { id }, data: { salesOwnerId: 业务.id } });
    await tx.customerPool.delete({ where: { customerId: id } });
    await 记换负责人(tx, [{ customerId: id, from: 占位, to: 业务.id }], 业务.id, "claim");
  });
}
const 领取条 = (p: 页props) => p.换负责人记录.filter((r) => r.kind === "claim");

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  组长 = await 造人("zu", "sales");
  业务 = await 造人("ye", "sales", 组长.id);
  占位 = (await prisma.user.create({ data: { email: "s9", name: "占位", title: "", role: "SALES", password: "x" } })).id;
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("客户详情页头的认领评级", () => {
  it("公海里的客户带级和分；不在公海的、开关关着的不下发", async () => {
    const 在 = await 客户("公海甲", ["A", 82], true);
    const 不在 = await 客户("自己的乙", ["B", 60], false);
    expect((await 页(业务, 在)).认领评级).toBeUndefined();
    await 开();
    expect((await 页(业务, 在)).认领评级).toMatchObject({ 级: "A", 分: 82 });
    expect((await 页(业务, 不在)).认领评级).toBeUndefined();
  });

  it("别业务线的公海客户：页面打得开，不下发评级", async () => {
    await 开();
    const id = await 客户("公海别线", ["A", 82], true);
    await prisma.customer.update({ where: { id }, data: { bizLine: "外贸" } });
    expect((await 页(业务, id)).认领评级).toMatchObject({ 级: "A" });
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect((await 页(业务, id)).认领评级).toBeUndefined();
  });

  it("名字要打码的人：页面打得开，不下发评级", async () => {
    await 开();
    const id = await 客户("公海打码", ["A", 82], true);
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect((await 页(业务, id)).认领评级).toBeUndefined();
  });
});

describe("领取记录带领取时评级", () => {
  it("上级看得到级和分，缺了写未评；领取人自己看不到；页头记录和历史变更两处一致", async () => {
    await 开();
    const 有 = await 客户("公海丙", ["A", 82], true);
    const 缺 = await 客户("公海丁", null, true);
    await 领走(有);
    await 领走(缺);
    // 领走之后重算出的分不回填到那条记录上
    await prisma.customerPoolRating.create({ data: { customerId: 缺, grade: "C", score: 10, basis: "[]", reason: "", version: "t", at: new Date(0) } });

    const 上 = 领取条(await 页(组长, 有));
    expect(上.map((r) => r.领取评级)).toEqual(["A，82 分"]);
    expect(换负责人一句(上[0])).toContain("领取时评级：A，82 分");
    expect(领取条(await 页(组长, 缺)).map((r) => r.领取评级)).toEqual(["未评"]);
    expect(await 历史(组长, 有)).toContain("领取时评级：A，82 分");
    expect(await 历史(组长, 缺)).toContain("领取时评级：未评");

    const 己 = 领取条(await 页(业务, 有));
    expect(己.length).toBe(1);
    expect(己[0].领取评级).toBeUndefined();
    expect(await 历史(业务, 有)).not.toContain("领取时评级");
  });

  it("开关关着：记录和原来一样，不多一个字", async () => {
    await 开();
    const 有 = await 客户("公海戊", ["A", 82], true);
    await 领走(有);
    await setSetting(公海评级开关key, false);
    expect(领取条(await 页(组长, 有))[0]).not.toHaveProperty("领取评级");
    expect(await 历史(组长, 有)).not.toContain("领取时评级");
  });
});
