/**
 * 客户详情项目区：市场成员自己建、已分给销售的项目（只看进度，不当页签）要给个数和去处，空状态不说「还没有项目」（3703 12-01）。
 * 读项目区 的 只看进度数 / 只看进度去 / 锁数：市场身份的人和按部门认的市场成员都算；自己负责的、进了组的、别人建的、公海里的、普通销售不算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[] }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  // 同 ent-cust-detail-queries：带 query 事件的子类，开着时记下每句 SQL
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null }, 在请求: false }));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: () => undefined };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/SameNumberBanner", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 沟通都不能记话 } from "@/lib/project/follow-needs-project-text";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目区, 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";

let 纯渠运: string, 市场部销售: string, 普通销售: string, 同事: string;
let 序 = 0;
async function 人(name: string, bizRole: string, deptId: string | null = null, managerId: string | null = null) {
  const id = (await prisma.user.create({ data: { email: `${name}@t`, name, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, deptId, managerId } });
  return id;
}
/** 客户建档人 = 项目建的人（市场相关客户按客户建档人认） */
async function 项目(名: string, 负责: string, 建的: string) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwner: { connect: { id: 负责 } }, creator: { create: { userId: 建的 } } } })).id;
  return (await prisma.project.create({ data: { name: 名, customerId: c, ownerId: 负责, creatorId: 建的, phase: "线索", node: "线索验证" } })).id;
}
const 当 = (谁: string) => { mocks.user = { ...mocks.user, id: 谁, name: 谁 }; };
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  const 市场部 = (await prisma.entDept.create({ data: { name: "市场部" } })).id;
  市场部销售 = await 人("mkts", "sales", 市场部);
  普通销售 = await 人("plain", "sales");
  纯渠运 = await 人("chanonly", "channel_ops", 市场部);
  同事 = await 人("peer", "sales");
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });


async function 区(谁: string, 客户: string) {
  当(谁);
  return 以谁的身份(谁, async () => 读项目区(mocks.user, 客户, await 客户页项目列表(mocks.user, 客户), null, { 不取留痕: true, 问新建沟通: true }));
}
async function 同客户加(名: string, 客户: string, 负责: string, 建的: string, 额外: object = {}) {
  return (await prisma.project.create({ data: { name: 名, customerId: 客户, ownerId: 负责, creatorId: 建的, phase: "线索", node: "线索验证", ...额外 } })).id;
}
const 客户of = async (项目id: string) => (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } })).customerId;

describe("项目区：已分给销售的只看进度项目（市场成员）", () => {
  it.each([["渠道运营（市场视角）", () => 纯渠运]])("%s：只有已分出去的 → 个数 + 去处（搜项目名、hl 项目 id），锁数不重复数", async (_n, 谁) => {
    const a = await 项目("华东一期", 同事, 谁());
    const 客户 = await 客户of(a);
    const 区一 = await 区(谁(), 客户);
    // 渠道运营走市场身份那条；按部门的走部门那条：两条都要给个数
    expect(区一.只看进度数).toBe(1);
    expect(区一.只看进度去).toBe(`/customers?q=${encodeURIComponent("华东一期")}&hl=${encodeURIComponent(a)}`);
    expect(区一.页签们).toEqual([]);
    expect(区一.锁数).toBe(0);
  });

  it("只看进度 + 同事锁着的（别人建的）：两样各数各的", async () => {
    const a = await 项目("华东一期", 同事, 纯渠运);
    const 客户 = await 客户of(a);
    await 同客户加("同事自己建的", 客户, 同事, 同事);
    const r = await 区(纯渠运, 客户);
    expect(r.只看进度数).toBe(1);
    expect(r.锁数).toBe(1);
  });

  it("不算：自己负责的、已进组的、公海里的、普通销售、没有已分出去的客户", async () => {
    const 自己 = await 项目("自己的", 市场部销售, 市场部销售);
    const 客户 = await 客户of(自己);
    const 进组 = await 同客户加("进了组", 客户, 同事, 市场部销售);
    await prisma.projectMember.create({ data: { projectId: 进组, userId: 市场部销售, inviteStatus: "JOINED" } });
    await 同客户加("公海里", 客户, 同事, 市场部销售, { pooledAt: new Date() });
    const r = await 区(市场部销售, 客户);
    expect(r.只看进度数).toBeUndefined();
    expect(r.只看进度去).toBeUndefined();
    const 他建 = await 项目("普通销售建的", 同事, 普通销售);
    const 普 = await 区(普通销售, await 客户of(他建));
    expect(普.只看进度数).toBeUndefined();
  });

  it("[T-0846] 不能记沟通的原因：分出去的都结束了，不说「在推项目你都不是负责人」（个数照旧给）；同事真有在推的才说", async () => {
    const a = await 项目("分出去的", 同事, 纯渠运), 客户 = await 客户of(a);
    await prisma.project.update({ where: { id: a }, data: { result: "丢单" } });
    // 客户进了公海：不能一键建，也没有在推项目可说
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动" } });
    const r = await 区(纯渠运, 客户);
    expect(r.只看进度数).toBe(1);
    expect(r.新建沟通).toEqual({ 能: false });
    await 同客户加("同事自己建的", 客户, 同事, 同事);
    expect((await 区(纯渠运, 客户)).新建沟通).toEqual({ 能: false, 原因: 沟通都不能记话 });
  });

  it("[T-0893] 分出去的还在推：带「只看进度在推」；自己另有已结束的页签照带；都结束、进了公海、普通销售不带", async () => {
    const a = await 项目("分出去的", 同事, 纯渠运), 客户 = await 客户of(a);
    expect((await 区(纯渠运, 客户)).只看进度在推).toBe(true);
    const 自己 = await 同客户加("自己结束的", 客户, 纯渠运, 纯渠运, { result: "丢单" });
    const 有页签 = await 区(纯渠运, 客户);
    expect(有页签.当前?.p.id).toBe(自己);
    expect(有页签.只看进度在推).toBe(true);
    // 自己也有在推的：照那个项目的「新建沟通」，不说只能看
    const 在推 = await 同客户加("自己在推的", 客户, 纯渠运, 纯渠运);
    expect((await 区(纯渠运, 客户)).只看进度在推).toBeUndefined();
    await prisma.project.delete({ where: { id: 在推 } });
    expect((await 区(普通销售, 客户)).只看进度在推).toBeUndefined();
    await prisma.project.update({ where: { id: a }, data: { result: "丢单" } });
    expect((await 区(纯渠运, 客户)).只看进度在推).toBeUndefined();
    await prisma.project.update({ where: { id: a }, data: { result: null, pooledAt: new Date(1_700_000_000_000) } });
    expect((await 区(纯渠运, 客户)).只看进度在推).toBeUndefined();
  });

  it("[T-0893] 分出去的还在推、自己另有交付结清的：只看进度和「能记售后回访」真会同时有", async () => {
    const 客户 = await 客户of(await 项目("分出去的", 同事, 纯渠运));
    const 自己 = await 同客户加("自己交付的", 客户, 纯渠运, 纯渠运, { result: "交付结清" });
    const r = await 区(纯渠运, 客户);
    expect(r.当前?.p.id).toBe(自己);
    expect(r.只看进度在推).toBe(true);
    expect(r.当前?.p.能记售后回访).toBe(true);
  });

  it("有当前项目（有可看项目的客户）时不多查「只看进度」那句项目表；没有可看项目才查", async () => {
    // 渠运自己负责一个项目（可看、当前项目）+ 同客户已分给同事的一个（只看进度）：当前有了，不查
    const 自己 = await 项目("自己的", 纯渠运, 纯渠运);
    const 客户 = await 客户of(自己);
    await 同客户加("分出去的", 客户, 同事, 纯渠运);
    // 只看进度的项目们 那句项目表：只取 id、name、ownerId、creatorId、pooledAt、result、updatedAt 七列（别的句子列更多或更少）
    const 七列 = ["id", "name", "ownerId", "creatorId", "pooledAt", "result", "updatedAt"].map((c) => "`main`.`Project`.`" + c + "`").join(", ");
    const 只看那句 = () => 记.句.filter((q) => q.replace(/\s+/g, " ").startsWith("SELECT " + 七列 + " FROM")).length;
    记.开 = true;
    try {
      记.句 = [];
      const 有 = await 区(纯渠运, 客户);
      expect(有.当前).not.toBeNull();
      expect(有.只看进度数).toBeUndefined();
      expect(只看那句()).toBe(0);
      // 对照：只有分出去的（没有可看项目）→ 查一次、给个数
      const 仅 = await 项目("只分出去的", 同事, 纯渠运);
      记.句 = [];
      const 空 = await 区(纯渠运, await 客户of(仅));
      expect(空.当前).toBeNull();
      expect(空.只看进度数).toBe(1);
      expect(只看那句()).toBe(1);
    } finally { 记.开 = false; }
  });

  it("只看进度按部门：E-858 起放在市场部的销售不再算市场成员（不带标记、没有只看进度数），有市场角色的也不带", async () => {
    const a = await 项目("华东一期", 同事, 市场部销售);
    const r0 = await 区(市场部销售, await 客户of(a));
    expect(r0.只看进度按部门).toBeUndefined();
    expect(r0.只看进度数).toBeUndefined();
    const b = await 项目("华南一期", 同事, 纯渠运);
    expect((await 区(纯渠运, await 客户of(b))).只看进度按部门).toBeUndefined();
  });
});
