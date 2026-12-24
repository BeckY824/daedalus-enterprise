/** 公海分配 / 领取后马上撤销要整包退回（T-1070）：客户跟着勾的项目出了公海，回避名单变了，范围缓存（10 秒）得当场清。放回留痕按真实放回造 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取, 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
/** 固定时钟（毫秒），回避按北京自然日、冷却按满 90×24 小时，都从它往前推 */
const 现在 = 1_800_000_000_000;
const 一天 = 86_400_000;
const 公海项目 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  const p = await prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
const 公海客户 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), poolPrevOwnerId: 放的人.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 放的人.id, at } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toOwnerId: c.salesOwnerId } });
  return c;
};
const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 在公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  销管 = await 造人("mgr", "SALES", "sales_mgr,sales", "内贸");
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

const 名下项目 = async (customerId: string, 放的人: 人) => {
  序号 += 1;
  const at = new Date(Date.now() - 一天);
  const p = await prisma.project.create({ data: { name: `名下项目${序号}`, customerId, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
type 成 = Extract<Awaited<ReturnType<typeof 分配公海>>, { ok: true }>;

/** 撤销条：整包里有客户的走项目那一条，撤完客户、项目都回公海，说法不带「没撤」 */
const 都回去了 = async (客户: { id: string }[], 项目: { id: string }[]) => {
  for (const c of 客户) expect(await 在公海(c.id)).toBe(true);
  for (const p of 项目) expect(await 项目归(p.id)).toBe("");
};
const 干净 = (撤: unknown, 几个: number) => {
  expect(撤).toMatchObject({ ok: true, updated: 几个 });
  expect((撤 as { 提示?: string }).提示 ?? "").toBe("");
  expect(撤).not.toHaveProperty("有没撤成");
};

beforeEach(async () => {
  vi.useRealTimers(); // 撤销时限拿库里默认的留痕时刻比，不能钉时钟
  await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id } });
  忘掉企业版范围();
});

describe("分配后马上撤销：客户和项目都回公海", () => {
  it("只勾别人放回的项目，客户是我放回的、跟着走", async () => {
    const 客 = await 公海客户(销管), 项 = await 名下项目(客.id, 系统管理员);
    const r = await 以(销管, () => 分配公海项目([项.id], 销售.id));
    if (!r.ok) throw new Error(r.error);
    expect(r.整包!.原.map((x) => x.id)).toEqual([客.id]);
    expect(await 在公海(客.id)).toBe(false);
    干净(await 以(销管, () => 撤销公海项目("分配", r.分到, r.给谁.id, r.整包)), 1);
    await 都回去了([客], [项]);
  });
  it("批量：两位客户各勾一个项目（一位客户我放回、一位别人放回）", async () => {
    const 甲 = await 公海客户(销管), 乙 = await 公海客户(系统管理员);
    const 项们 = [await 名下项目(甲.id, 系统管理员), await 名下项目(乙.id, 系统管理员)];
    const r = await 以(销管, () => 分配公海项目(项们.map((p) => p.id), 销售.id));
    if (!r.ok) throw new Error(r.error);
    干净(await 以(销管, () => 撤销公海项目("分配", r.分到, r.给谁.id, r.整包)), 2);
    await 都回去了([甲, 乙], 项们);
  });
  it("只勾客户，名下我放回的项目跟着走", async () => {
    const 客 = await 公海客户(系统管理员), 项 = await 名下项目(客.id, 销管);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id)) as 成;
    干净(await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, r.给谁!.id, r.公海项目)), 1);
    await 都回去了([客], [项]);
  });
  it("客户项目一起勾", async () => {
    const 客 = await 公海客户(系统管理员), 项 = await 名下项目(客.id, 系统管理员);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id, undefined, [项.id])) as 成;
    干净(await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, r.给谁!.id, r.公海项目)), 1);
    expect(r.项目!.领到).toEqual([]); // 项目随客户走了，撤销条只走客户那一条
    await 都回去了([客], [项]);
  });
});

describe("领取后马上撤销：客户和项目都回公海", () => {
  it.each(["只勾项目", "只勾客户", "一起勾", "批量"])("%s", async (哪种) => {
    const 客 = await 公海客户(系统管理员), 项 = await 名下项目(客.id, 系统管理员);
    const 另 = 哪种 === "批量" ? [await 公海客户(系统管理员)] : [];
    const 客ids = 哪种 === "只勾项目" ? [] : [客.id, ...另.map((c) => c.id)];
    const r = await 以(销售, () => 领取(客ids, true, 哪种 === "只勾客户" ? [] : [项.id])) as 成;
    expect(r).toMatchObject({ ok: true });
    if (r.updated) 干净(await 以(销售, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目)), r.updated);
    if (r.项目?.领到.length) 干净(await 以(销售, () => 撤销公海项目("领取", r.项目!.领到)), r.项目.领到.length);
    await 都回去了([客, ...另], [项]);
  });
});

const 看得到 = (u: 人, id: string) => 以(u, async () => !!(await prisma.customer.findUnique({ where: { id }, select: { id: true } })));

describe("范围缓存当场清（不等 10 秒）", () => {
  it("线索分配整包带出公海客户：放回人马上看得到", async () => {
    const 客 = await 公海客户(销管), 项 = await 名下项目(客.id, 系统管理员);
    await setSetting(规则.线索分配.key, true); invalidateSettingsCache(); // 本文件每条都 resetDb，不影响别的用例
    expect(await 看得到(销管, 客.id)).toBe(false);
    // 放回人自己看不到公海客户名下的项目（11-03 回避），项目页这个入口换总管理来分；要验的是放回人的范围缓存当场清
    const 分 = await 以(系统管理员, () => 分配线索({ projectId: 项.id, toUserId: 销售.id })); expect(分, JSON.stringify(分)).toMatchObject({ ok: true });
    expect(await 在公海(客.id)).toBe(false);
    expect(await 看得到(销管, 客.id)).toBe(true);
  });
  it("撤销领取把客户放回公海：原放回人马上看不到", async () => {
    const 客 = await 公海客户(销管);
    const r = await 以(销售, () => 领取([客.id])) as 成;
    expect(await 看得到(销管, 客.id)).toBe(true);
    干净(await 以(销售, () => 撤销公海("领取", r.原负责人!, r.带过来, undefined, r.公海项目)), 1);
    expect(await 看得到(销管, 客.id)).toBe(false);
  });
});

describe("自己放回的客户，领它下面的项目", () => {
  it("说清是自己放回的，不说被人领走了", async () => {
    const 客 = await 公海客户(销售), 项 = await 名下项目(客.id, 系统管理员);
    const r = await 以(销售, () => 领取([], true, [项.id])) as 成;
    expect(r.项目!.没领到).toEqual([{ id: 项.id, 原因: "这家客户是你放回公海的，89 天内领不回来" }]);
    expect(await 项目归(项.id)).toBe("");
  });
});

describe("分给自己管理范围外的同事：当场回「撤不了」（T-1076）", () => {
  const 外人 = () => 造人("other", "SALES", "sales", "内贸");
  it("客户、项目整包都带标记，且撤销确实撤不动；分给自己下属不带", async () => {
    const 外 = await 外人();
    忘掉企业版范围();
    const 客 = await 公海客户(系统管理员);
    const r = await 以(销管, () => 分配公海([客.id], 外.id)) as 成;
    expect(r.撤不了).toContain(`${外.name}不在你的管理范围`);
    expect(await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, r.给谁!.id, r.公海项目))).toMatchObject({ ok: false });
    const 客2 = await 公海客户(系统管理员), 项 = await 名下项目(客2.id, 系统管理员);
    const p = await 以(销管, () => 分配公海项目([项.id], 外.id));
    if (!p.ok) throw new Error(p.error);
    expect(p.撤不了).toContain("找总管理");
    const 客3 = await 公海客户(系统管理员);
    const 内 = await 以(销管, () => 分配公海([客3.id], 销售.id)) as 成;
    expect(内.撤不了).toBeUndefined();
  });
});
