/** T-1073「说清为什么到期」：默认到期最久在前；行上的原定取最久一条；接力框「上次」不漏「隐藏接手前」和看不到的沟通。时钟固定在跑测试那天中午 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 在请求: false }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => { if (!mocks.在请求) throw new Error("不在请求里"); return { get: () => undefined }; } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户沟通汇总 } from "@/lib/enterprise/customer-follow-feed";
import CustomersPage from "@/app/(app)/customers/page";
import { GET as 下一位路由 } from "@/app/api/customers/due-next/route";
import type { 到期, 抬头 } from "@/lib/next-due";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 天 = 24 * 3600_000;
const 基 = new Date(new Date().setHours(12, 0, 0, 0)).getTime();
const 造人 = async (key: string, bizRole: string, managerId: string | null = null, deptId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId, deptId } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
let 序 = 0;
const 建客户 = async (owner: 人, creatorId?: string) => {
  序 += 1;
  return prisma.customer.create({ data: { name: `到期客户${序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: owner.id, createdAt: new Date(基 - (100 - 序) * 天), ...(creatorId ? { creator: { create: { userId: creatorId } } } : {}) } });
};
const 建项目 = (customerId: string, owner: 人, 下一步?: { 偏: number; 话?: string }) => {
  序 += 1;
  return prisma.project.create({ data: { name: `项目${序}`, customerId, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育", ...(下一步 ? { nextStepAt: new Date(基 + 下一步.偏 * 天), nextStepText: 下一步.话 ?? null } : {}) } });
};
const 计划 = (customerId: string, owner: 人, 偏: number, subject = "回访") => prisma.followPlan.create({ data: { subject, plannedAt: new Date(基 + 偏 * 天), customerId, ownerId: owner.id } });
const 记 = async (customerId: string, owner: 人, 偏: number, content: string, projectId?: string) => {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content, customerId, ownerId: owner.id, occurredAt: new Date(基 + 偏 * 天) } });
  if (projectId) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: "潜客培育" } });
};
type 行 = { id: string; 到期?: 到期 };
const 打开 = async (谁: 人, sp: Record<string, string>): Promise<行[]> => {
  mocks.user = { ...谁 };
  mocks.在请求 = true;
  try {
    return ((await 以谁的身份(谁.id, () => CustomersPage({ searchParams: Promise.resolve(sp) } as never))) as ReactElement<{ rows: 行[] }>).props.rows;
  } finally { mocks.在请求 = false; }
};
const 次序 = async (谁: 人, sp: Record<string, string> = {}) => (await 打开(谁, { scope: "due", ...sp })).map((r) => r.id);
const 问 = <T>(谁: 人, q: string): Promise<T> => {
  mocks.user = { ...谁 };
  return 以谁的身份(谁.id, async () => (await 下一位路由(new NextRequest(`http://x/api/customers/due-next${q}`))).json() as Promise<T>);
};
/** 客户页「沟通记录」给这个人看的正文（接力抬头要和它一个口径） */
const 客户页沟通 = (谁: 人, id: string) => { mocks.user = { ...谁 }; return 以谁的身份(谁.id, async () => (await 客户沟通汇总(谁, id)).rows.map((f) => f.content).join()); };
const 看抬头 = async (谁: 人, id: string) => (await 问<{ 抬头: 抬头 | null }>(谁, `?one=${id}`)).抬头;

let 经理: 人, 甲: 人, 乙: 人, 市管: 人, 渠运: 人;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true);
  序 = 0;
  经理 = await 造人("jl", "sales_mgr");
  甲 = await 造人("jia", "sales", 经理.id);
  乙 = await 造人("yi", "sales");
  const 市场部 = (await prisma.entDept.create({ data: { name: "市场部" } })).id;
  市管 = await 造人("sg", "marketing_mgr", null, 市场部);
  渠运 = await 造人("qy", "channel_ops", 市管.id, 市场部);
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 能看项目, 创建人只读看 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
it("probe 市场只建项目", async () => {
  for (const 谁 of [渠运, 市管]) {
    const c = await 建客户(甲);
    const p = await prisma.project.create({ data: { name: "市场建的项目" + 谁.name, customerId: c.id, ownerId: 甲.id, creatorId: 谁.id, phase: "线索", node: "潜客培育" } });
    await 记(c.id, 甲, -3, "销售记的底价", p.id);
    忘掉企业版范围();
    mocks.user = { ...谁 };
    const 出 = await 以谁的身份(谁.id, async () => {
      const org = await 权限组织();
      const 客 = await prisma.customer.findFirst({ where: { id: c.id }, select: { id: true } });
      const 项 = await prisma.project.findFirst({ where: { id: p.id }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true } });
      let 页 = "";
      mocks.在请求 = true;
      try { const el = await CustomerPage({ params: Promise.resolve({ id: c.id }), searchParams: Promise.resolve({}) } as never) as any; 页 = (el?.type?.name ?? "?") + " " + Object.keys(el?.props ?? {}).join(","); }
      catch (e) { 页 = String((e as Error).message).slice(0, 80); }
      finally { mocks.在请求 = false; }
      return { 看得到客户: !!客, 看得到项目: !!项, 只读看: 项 ? 创建人只读看(谁 as never, { ...项, members: [] } as never, org) : null, 页 };
    });
    console.log("PROBE", 谁.name, JSON.stringify(出), JSON.stringify(await 看抬头(谁, c.id)), JSON.stringify(await 客户页沟通(谁, c.id)));
  }
});
