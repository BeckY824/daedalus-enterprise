/**
 * 客户页 AI 面板的只读说明（U218）：页面用服务端 AI写不了 算好，传给记录页。
 * 只读管理员 / 教练 / 只看某人 有话，销售没有；没设业务角色点不进客户页；切换视图时是看别人那句。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  视图中: false,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图中跳过: async () => mocks.视图中 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import type { ReactElement } from "react";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 视图只读话 } from "@/lib/enterprise/view-as-words";
import CustomerPage from "@/app/(app)/customers/[id]/page";

async function 造人(name: string, bizRole: string | null) {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role: "SALES", password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${name}@x`, role: "SALES", title: "", avatar: null };
}
const 造客户 = async (ownerId: string) => (await prisma.customer.create({ data: { name: "测试客户", phone: "13900000031", salesOwnerId: ownerId } })).id;
async function 页面话(u: typeof mocks.user, id: string) {
  mocks.user = { ...u };
  忘掉企业版范围();
  const el = (await 以谁的身份(u.id, () => CustomerPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never))) as ReactElement<{ AI写不了话?: string | null }>;
  return el.props.AI写不了话;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  mocks.视图中 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("客户页传给 AI 面板的只读话", () => {
  it.each([
    ["只读管理员", "admin", "管理员只能看"],
    ["销售教练", "coach", "销售教练只能看"],
  ])("%s 有话", async (_名, 角色, 话) => {
    const 销 = await 造人("seller", "sales");
    const me = await 造人("reader", 角色);
    expect(await 页面话(me, await 造客户(销.id))).toContain(话);
  });
  it("没设业务角色：客户页本来就点不进（404），到不了面板", async () => {
    const me = await 造人("norole", null);
    await expect(页面话(me, await 造客户(me.id))).rejects.toThrow("NOT_FOUND");
  });
  it("只看某人有话", async () => {
    const 目标 = await 造人("target", "sales");
    const me = await 造人("watcher", "marketing_mgr");
    await setSetting(只看某人键, { [me.id]: 目标.id });
    invalidateSettingsCache();
    expect(await 页面话(me, await 造客户(目标.id))).toContain("只看某人");
  });
  it("销售没有；切换视图时是看别人那句", async () => {
    const me = await 造人("seller", "sales");
    const id = await 造客户(me.id);
    expect(await 页面话(me, id)).toBeNull();
    mocks.视图中 = true;
    expect(await 页面话(me, id)).toBe(视图只读话);
  });
});
