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

describe("默认次序和行上原定", () => {
  it("到期最久在前，接力次序一致；点了列头听用户的；星标排前照旧叠；别的页签不变", async () => {
    const [一, 五, 二, 今] = [await 建客户(甲), await 建客户(甲), await 建客户(甲), await 建客户(甲)];
    await 计划(一.id, 甲, -1); await 计划(五.id, 甲, -5); await 计划(二.id, 甲, -2); await 计划(今.id, 甲, 0);
    const 久在前 = [五.id, 二.id, 一.id, 今.id];
    expect(await 次序(甲)).toEqual(久在前);
    expect((await 问<{ ids: string[] }>(甲, `?href=${encodeURIComponent("/customers?scope=due")}`)).ids).toEqual(久在前);
    expect(await 次序(甲, { pageSize: "10", sort: "created-asc" })).toEqual([一.id, 五.id, 二.id, 今.id]);
    const 我负责 = await 打开(甲, { scope: "mine" });
    expect(我负责.map((r) => r.id)).toEqual([今.id, 二.id, 五.id, 一.id]);
    expect(我负责.every((r) => !r.到期)).toBe(true);
    await prisma.customerStar.create({ data: { userId: 甲.id, customerId: 一.id, onAt: new Date(基) } });
    忘掉企业版范围();
    expect(await 次序(甲, { starTop: "1" })).toEqual([一.id, 五.id, 二.id, 今.id]);
  });
  it("停在这一页又点了只看星标：列的是全部星标，没到期的也在，不只剩到期的那几位", async () => {
    const 到 = await 建客户(甲), 没到 = await 建客户(甲), 没星 = await 建客户(甲);
    await 计划(到.id, 甲, -2); await 计划(没星.id, 甲, -3);
    await prisma.customerStar.createMany({ data: [到.id, 没到.id].map((customerId) => ({ customerId, userId: 甲.id })) });
    expect((await 次序(甲, { star: "1" })).sort()).toEqual([到.id, 没到.id].sort());
  });
  it("三处来源取最久一条、其余记数；今天记 0；客户不归我照实说", async () => {
    const [多, 今, 别] = [await 建客户(甲), await 建客户(甲), await 建客户(乙)];
    await 计划(多.id, 甲, -1);
    await prisma.task.create({ data: { title: "寄样", dueAt: new Date(基 - 4 * 天), customerId: 多.id, ownerId: 甲.id } });
    await 建项目(多.id, 甲, { 偏: -2, 话: "回个价" });
    await 建项目(今.id, 甲, { 偏: 0, 话: "约拜访" });
    // 客户归别人、本人负责项目到期：看得到这位客户要进了项目组（P-看-19），进了才在名单里
    await prisma.projectMember.create({ data: { projectId: (await 建项目(别.id, 甲, { 偏: -3 })).id, userId: 甲.id, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    const 行 = new Map((await 打开(甲, { scope: "due" })).map((r) => [r.id, r.到期]));
    expect(行.get(多.id)).toEqual({ 下一步: "寄样", 过期: 4, 另有: 2, 本人: true });
    expect(行.get(今.id)).toEqual({ 下一步: "约拜访", 过期: 0, 另有: 0, 本人: true });
    expect(行.get(别.id)).toEqual({ 下一步: "", 过期: 3, 另有: 0, 本人: false });
  });
});

describe("接力框顶那一行", () => {
  it("销售接手：会被「隐藏接手前」藏掉的不出；自己记了才出；以后的不算", async () => {
    const c = await 建客户(甲);
    const p = await 建项目(c.id, 甲, { 偏: -1, 话: "回访" });
    expect(await 看抬头(甲, c.id)).toEqual({ 原定: "回访", 上次: "还没有沟通记录" });
    await 记(c.id, 乙, -9, "前任记的底价", p.id);
    expect((await 看抬头(甲, c.id))!.上次).toBe("接手后还没有沟通");
    await 记(c.id, 甲, -3, "对方说  等预算\n下月再看", p.id);
    await 记(c.id, 乙, -2, "组员补的一句", p.id);
    await 记(c.id, 甲, 2, "后天的预约", p.id);
    expect((await 看抬头(甲, c.id))!.上次).toMatch(/^上次 (\d{4}-)?\d\d-\d\d：对方说 等预算 下月再看$/);
  });
  it("销售：别人项目上的不出；看不到的客户整行不给", async () => {
    const c = await 建客户(甲);
    await 计划(c.id, 甲, -1);
    await 记(c.id, 乙, -1, "别人项目上的底价", (await 建项目(c.id, 乙)).id);
    忘掉企业版范围();
    expect((await 看抬头(甲, c.id))!.上次).toBe("还没有沟通记录");
    const 别家 = await 建客户(乙);
    忘掉企业版范围();
    expect(await 看抬头(甲, 别家.id)).toBeNull();
  });
  it("销售管理：下属项目上看得到的照给；平级销售拿不到", async () => {
    const c = await 建客户(甲);
    await 记(c.id, 甲, -2, "下属聊到交期", (await 建项目(c.id, 甲)).id);
    await 计划(c.id, 经理, -1, "陪访");
    忘掉企业版范围();
    expect(await 看抬头(经理, c.id)).toMatchObject({ 原定: "陪访", 上次: expect.stringContaining("下属聊到交期") });
    expect(await 看抬头(乙, c.id)).toBeNull();
  });
  it("渠道运营、市场管理：自己建的客户照客户页给（E-745），导入带进来的旧沟通不给", async () => {
    for (const 谁 of [渠运, 市管]) {
      const c = await 建客户(甲, 谁.id); // 自己建、已分给销售，没进项目组
      const p = await 建项目(c.id, 甲);
      await 记(c.id, 甲, -3, "销售记的底价", p.id);
      await 计划(c.id, 谁, -1);
      忘掉企业版范围();
      expect(await 客户页沟通(谁, c.id), 谁.name).toContain("底价");
      expect((await 看抬头(谁, c.id))!.上次, 谁.name).toContain("底价");
      const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: c.id } });
      await prisma.entExternalRef.create({ data: { source: "old", entity: "followup", externalId: f.id, targetId: f.id, fingerprint: "", written: "{}", raw: "{}" } });
      忘掉企业版范围();
      expect(await 客户页沟通(谁, c.id), 谁.name).not.toContain("底价");
      expect((await 看抬头(谁, c.id))!.上次, 谁.name).not.toContain("底价");
    }
  });
});
