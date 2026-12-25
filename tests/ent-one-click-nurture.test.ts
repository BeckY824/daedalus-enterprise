/**
 * 一键建普通培育项目（T-0763，Even E-1511 / E-1512）：客户名下没有在推项目、记不了沟通时，点一下建一个接着记。
 *   - 走 给客户建项目 同一个收口：和从向导建出来的比，分配方式、节点、创建人 / 负责人、持有数、日志都一样，不带「仅记录用」
 *   - 成交过的客户显示后售培育，库里仍存潜客培育；市场成员建给自己 = 暂不分配，销售 = 个人自持
 *   - 连点、两人同时点只建一个，后到的直接用已有的；同事刚建了我记不了的 → 不建、说清楚
 *   - 没权限、切换视图、公海客户：服务端拒，一个都不建；自己建不拦持有上限（同向导，M-公海-18 只拦指派）
 *   - 市场管理、要判市场的市场成员、要客户负责人确认的：不摆按钮，说原因和下一步；硬点服务端拒，同一句
 *   - 建完带回「请在 X 前记录一条有效沟通」，和向导同一句
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: (n: string) => (mocks.票.has(n) ? { name: n, value: mocks.票.get(n)! } : undefined), set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

/** 给了时刻：按钮建出来那条的建档时刻挪到这一刻，截止也按它算（不看真实今天）；没给 = 原样 */
const 钟 = vi.hoisted(() => ({ 现在: null as Date | null }));
vi.mock("@/lib/enterprise/reply-overdue", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/reply-overdue")>();
  return { ...m, 起链话: async (ids: readonly string[]) => {
    if (!钟.现在) return m.起链话(ids);
    const { prisma } = await import("@/lib/prisma");
    await prisma.project.updateMany({ where: { id: { in: [...ids] } }, data: { createdAt: 钟.现在 } });
    return m.起链话(ids, 钟.现在);
  } };
});

/** 建给自己的分配方式 被算了几次：它绕过缓存重读整张组织 */
const 算 = vi.hoisted(() => ({ 次: 0 }));
vi.mock("@/lib/project/self-assign-mode", async (原) => {
  const m = await 原<typeof import("@/lib/project/self-assign-mode")>();
  return { ...m, 建给自己的分配方式: (...a: Parameters<typeof m.建给自己的分配方式>) => { 算.次++; return m.建给自己的分配方式(...a); } };
});

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 签视图票, 视图票 } from "@/lib/enterprise/view-as";
import { 公海客户先领取话 } from "@/lib/enterprise/pool-rules";
import { 看全部 } from "@/lib/team-scope";
import { 沟通都不能记话 } from "@/lib/project/follow-needs-project";
import { 不是这位客户项目话, 市场管理一键话, 要判市场一键话, 要确认一键话 } from "@/lib/project/follow-needs-project-text";
import { 市场判定开关key } from "@/lib/enterprise/market-judge-core";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 持有数 } from "@/lib/project/db";
import { 不算补建 } from "@/lib/project/system-created";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 一键建培育项目, 能一键建培育, 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";
import { 北京日期 } from "./helpers/beijing-date";

type 人 = typeof mocks.user;
let 总管: 人, 市场: 人, 甲: 人, 乙: 人;
let 序 = 0;
const 造人 = async (key: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `成员${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 客户 = async (ownerId: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: ownerId, contacts: { create: { name: "联系人甲" } } } })).id;
const 项目 = (customerId: string, ownerId: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId, ...补 } });
const 在推 = (customerId: string) => 看全部(() => prisma.project.findMany({ where: { customerId, result: null, pooledAt: null } }));
const 新建数 = () => 看全部(() => prisma.project.count({ where: 不算补建 }));
const 总数 = () => 看全部(() => prisma.project.count());
const 向导建 = (u: 人, customerId: string, 分配方式: number) => 以(u, () => 给客户建项目({
  customerId, 项目: { name: "向导建的", ownerId: u.id, 业务线: "内贸", 分配方式 },
  跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 下一步: "发报价", 下一步时间: 北京日期(1) },
}));

beforeEach(async () => {
  await resetDb();
  mocks.票.clear();
  钟.现在 = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache();
  总管 = await 造人("dir", "director", "ADMIN");
  市场 = await 造人("mkt", "channel_ops");
  甲 = await 造人("jia", "sales");
  乙 = await 造人("yi", "sales");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("一键建培育项目", () => {
  it("没有在推项目：点一下建好、能接着记沟通；普通项目，不带「仅记录用」", async () => {
    const c = await 客户(甲.id);
    await 项目(c, 甲.id, { result: "丢单" });
    expect(await 以(甲, () => 能一键建培育(c))).toEqual({ 能: true });
    const r = await 以(甲, () => 一键建培育项目(c));
    expect(r).toMatchObject({ ok: true, 进程: "潜客培育" });
    const [p, ...多] = await 在推(c);
    expect(多).toEqual([]);
    expect(p).toMatchObject({ phase: "线索", node: "潜客培育", ownerId: 甲.id, creatorId: 甲.id, assignMode: "个人自持", bizLine: "内贸", source: null, importBatch: null });
    expect(await 看全部(() => prisma.followUp.count())).toBe(0);
    expect(await 以(甲, () => 能一键建培育(c))).toEqual({ 能: false });
    const 记 = await 以(甲, () => saveFollowUp({ customerId: c, type: "PHONE", content: "聊了报价和交期", status: "已完成", occurredAt: `${北京日期()} 00:00` }));
    expect(记).toMatchObject({ ok: true });
    expect((await 看全部(() => prisma.followUpProject.findFirstOrThrow())).projectId).toBe(p.id);
  });

  it("成交过的客户：显示后售培育，库里仍存潜客培育", async () => {
    const c = await 客户(甲.id);
    await 项目(c, 甲.id, { phase: "订单", node: "交付", result: "交付结清", closedAt: new Date(0) });
    expect(await 以(甲, () => 一键建培育项目(c))).toMatchObject({ ok: true, 进程: "后售培育" });
    expect((await 在推(c)).map((p) => p.node)).toEqual(["潜客培育"]);
  });

  it("和从向导建的一致：项目各格、持有数、新建数、节点留痕、操作日志", async () => {
    const [一, 二] = [await 客户(甲.id), await 客户(甲.id)];
    expect(await 向导建(甲, 一, 4)).toMatchObject({ ok: true });
    const 持有1 = await 看全部(() => 持有数(prisma, 甲.id));
    const 新建1 = await 新建数();
    expect(await 以(甲, () => 一键建培育项目(二))).toMatchObject({ ok: true });
    expect(await 看全部(() => 持有数(prisma, 甲.id))).toBe(持有1 * 2);
    expect(await 新建数()).toBe(新建1 * 2);
    const [[a], [b]] = [await 在推(一), await 在推(二)];
    const 比 = (p: typeof a) => ({ phase: p.phase, node: p.node, assignMode: p.assignMode, bizLine: p.bizLine, source: p.source, importBatch: p.importBatch, ownerId: p.ownerId, creatorId: p.creatorId, amount: p.amount, currency: p.currency, channelId: p.channelId, awaitAssignAt: p.awaitAssignAt });
    expect(比(b)).toEqual(比(a));
    expect(await 看全部(() => prisma.projectNodeLog.count({ where: { projectId: b.id } }))).toBe(await 看全部(() => prisma.projectNodeLog.count({ where: { projectId: a.id } })));
    expect(await 看全部(() => prisma.auditLog.count({ where: { entity: "Project", entityId: b.id, action: "create" } }))).toBe(1);
  });

  it("市场成员建给自己 = 暂不分配", async () => {
    const c = await 客户(市场.id);
    const r = await 以(市场, () => 一键建培育项目(c));
    expect(r).toMatchObject({ ok: true });
    expect((await 在推(c))[0]).toMatchObject({ assignMode: "暂不分配", ownerId: 市场.id });
  });
});

describe("建完带回限时提示", () => {
  it("负责人没跟过这位客户：带回「请在 X 前记录一条有效沟通」，和向导同一句；跟过的不带", async () => {
    const 周一九点 = new Date(4 * 86400_000 + 3600_000); // 1970-01-05 周一 09:00 北京
    设公司自定日([]);
    await setSetting(规则.线索分配.key, true);
    await setSetting(超时转生效key, new Date(0).toISOString());
    invalidateSettingsCache();
    钟.现在 = 周一九点;
    const [一, 二] = [await 客户(甲.id), await 客户(甲.id)];
    const r = await 以(甲, () => 一键建培育项目(一));
    expect(r).toMatchObject({ ok: true, 提示: "请在 今天 10:30 前记录一条有效沟通" });
    // 向导：首条不算有效沟通（太短）时出的那一句
    const 导 = await 以(甲, () => 给客户建项目({ customerId: 二, 项目: { name: "向导建的", ownerId: 甲.id, 业务线: "内贸", 分配方式: 4 }, 跟进: { type: "PHONE", content: "好的", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 下一步: "发报价", 下一步时间: 北京日期(1) } }));
    expect(导).toMatchObject({ ok: true, 提示: r.ok && r.提示 });
    // 市场成员自己留着的不会被收回：没有这句，也不带别的话
    const m = await 以(市场, async () => 一键建培育项目(await 客户(市场.id)));
    expect(m.ok && m.提示).toBeUndefined();
  });
});

describe("只建一个", () => {
  it("同时点两次：只建一个，后到的用先建的那个", async () => {
    const c = await 客户(甲.id);
    const [a, b] = await Promise.all([以(甲, () => 一键建培育项目(c)), 以(甲, () => 一键建培育项目(c))]);
    expect(await 在推(c)).toHaveLength(1);
    expect(a.ok && b.ok && a.projectId === b.projectId).toBe(true);
    expect([a, b].filter((r) => r.ok && r.已有)).toHaveLength(1);
  });

  it("同一个人连点 5 次：只建一个，都拿到同一个项目", async () => {
    const c = await 客户(甲.id);
    const rs = await Promise.all(Array.from({ length: 5 }, () => 以(甲, () => 一键建培育项目(c))));
    const [p, ...多] = await 在推(c);
    expect(多).toEqual([]);
    expect(rs.map((r) => (r.ok ? r.projectId : r.error))).toEqual(Array(5).fill(p.id));
    expect(rs.filter((r) => r.ok && r.已有)).toHaveLength(4);
  });

  it("两个人同时点（负责人和总管理）：只建一个", async () => {
    const c = await 客户(甲.id);
    await Promise.all([以(甲, () => 一键建培育项目(c)), 以(总管, () => 一键建培育项目(c))]);
    expect(await 在推(c)).toHaveLength(1);
  });

  it("名下已有同事在推、我记不了的项目：不建，说清楚；按钮也不摆", async () => {
    const c = await 客户(甲.id);
    await 项目(c, 乙.id);
    expect(await 以(甲, () => 能一键建培育(c))).toEqual({ 能: false });
    expect(await 以(甲, () => 一键建培育项目(c))).toEqual({ ok: false, error: 沟通都不能记话 });
    expect(await 在推(c)).toHaveLength(1);
  });
});

describe("服务端拒，一个都不建", () => {
  it("同事的客户：看不到或只读", async () => {
    const c = await 客户(甲.id);
    expect(await 以(乙, () => 能一键建培育(c))).toEqual({ 能: false });
    expect((await 以(乙, () => 一键建培育项目(c))).ok).toBe(false);
    expect(await 总数()).toBe(0);
  });

  it("切换视图（只读）", async () => {
    const c = await 客户(甲.id);
    mocks.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(总管.id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
    mocks.票.set(视图票, await 签视图票(总管.id, 甲.id, (JSON.parse(Buffer.from(mocks.票.get("crm_session")!.split(".")[1], "base64url").toString()) as { iat: number }).iat * 1000));
    expect(await 以(甲, () => 能一键建培育(c))).toEqual({ 能: false });
    const r = await 以(甲, () => 一键建培育项目(c)).catch((e: Error) => ({ ok: false as const, error: e.message }));
    expect(r.ok).toBe(false);
    mocks.票.clear();
    expect(await 总数()).toBe(0);
  });

  it("市场管理：不建，说原因和下一步；照那句走「新建项目」指定给销售建得成", async () => {
    const 市管 = await 造人("mm", "marketing_mgr");
    忘掉企业版范围();
    const c = await 客户(市管.id);
    expect(await 以(市管, () => 能一键建培育(c))).toEqual({ 能: false, 原因: 市场管理一键话 });
    expect(await 以(市管, () => 一键建培育项目(c))).toEqual({ ok: false, error: 市场管理一键话 });
    expect(await 总数()).toBe(0);
    expect(await 以(市管, () => 给客户建项目({ customerId: c, 项目: { name: "指定的", ownerId: 甲.id, 业务线: "内贸", 分配方式: 0 }, 跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 下一步: "发报价", 下一步时间: 北京日期(1) } }))).toMatchObject({ ok: true });
  });

  it("市场判定开着的市场成员：不建，说先判定；销售不受影响", async () => {
    await setSetting(市场判定开关key, true);
    invalidateSettingsCache();
    const c = await 客户(市场.id);
    expect(await 以(市场, () => 能一键建培育(c))).toEqual({ 能: false, 原因: 要判市场一键话 });
    expect(await 以(市场, () => 一键建培育项目(c))).toEqual({ ok: false, error: 要判市场一键话 });
    expect(await 总数()).toBe(0);
    const 销 = await 客户(甲.id);
    expect(await 以(甲, () => 能一键建培育(销))).toEqual({ 能: true });
  });

  it("要客户负责人确认的：不建，说走「新建项目」；负责人自己照建", async () => {
    await setSetting(规则.共享确认.key, true);
    invalidateSettingsCache();
    const c = await 客户(甲.id);
    expect(await 以(总管, () => 能一键建培育(c))).toEqual({ 能: false, 原因: 要确认一键话 });
    expect(await 以(总管, () => 一键建培育项目(c))).toEqual({ ok: false, error: 要确认一键话 });
    expect(await 总数()).toBe(0);
    expect(await 以(甲, () => 一键建培育项目(c))).toMatchObject({ ok: true });
  });

  it("只问摆不摆按钮时不去算分配方式：客户详情每次打开都问，算它要绕过缓存重读整张组织，30 人同时开就慢", async () => {
    const 自己的 = await 客户(甲.id), 别人的 = await 客户(乙.id);
    算.次 = 0;
    expect(await 以(甲, () => 能一键建培育(自己的))).toEqual({ 能: true });
    await 以(总管, () => 能一键建培育(别人的));
    expect(算.次).toBe(0);
    expect((await 以(甲, () => 一键建培育项目(自己的))).ok).toBe(true);
    expect(算.次).toBeGreaterThan(0); // 真建的时候照旧要算
  });

  it("公海客户：先领取", async () => {
    const c = await 客户(甲.id);
    await prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
    expect(await 以(甲, () => 能一键建培育(c))).toEqual({ 能: false });
    expect(await 以(甲, () => 一键建培育项目(c))).toEqual({ ok: false, error: 公海客户先领取话 });
    expect(await 总数()).toBe(0);
  });
});

it("到持有上限：自己建照建，和向导一样", async () => {
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
  invalidateSettingsCache();
  await 项目(await 客户(甲.id), 甲.id);
  const [一, 二] = [await 客户(甲.id), await 客户(甲.id)];
  expect(await 以(甲, () => 一键建培育项目(一))).toMatchObject({ ok: true });
  expect(await 向导建(甲, 二, 4)).toMatchObject({ ok: true });
  expect(await 在推(一)).toHaveLength(1);
});

describe("从客户页记沟通，项目是别家客户的（关联进来的）", () => {
  const 记 = (projectId: string, 客户页?: string) => 以(甲, () => 记项目沟通Action(projectId, {
    type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 阶段: "线索", 下一步: "发报价", 下一步时间: `${北京日期(1)} 10:00`,
  } as never, undefined, undefined, 客户页));
  const 条数 = () => 看全部(() => prisma.followUp.count());

  it("这位客户没有在推项目、能一键建：拦下，一条都不写；这位客户自己的项目、别处（不带客户页）照记", async () => {
    const [本, 别] = [await 客户(甲.id), await 客户(甲.id)];
    const 别家 = await 项目(别, 甲.id);
    expect(await 记(别家.id, 本)).toEqual({ ok: false, error: 不是这位客户项目话 });
    expect(await 条数()).toBe(0);
    expect(await 记(别家.id, 别)).toMatchObject({ ok: true });
    expect(await 记(别家.id)).toMatchObject({ ok: true });
  });

  it("这位客户自己有在推项目：照旧能记到关联项目上", async () => {
    const [本, 别] = [await 客户(甲.id), await 客户(甲.id)];
    await 项目(本, 甲.id);
    const 别家 = await 项目(别, 甲.id);
    expect(await 记(别家.id, 本)).toMatchObject({ ok: true });
  });
});
