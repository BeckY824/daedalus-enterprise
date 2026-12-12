/**
 * 公海按业务线：领取 / 分配 / 转让只带本线（P-公海-21 / P-公海-28 / P-公海-31，E-494 S8、E-515）。
 * 开关 pool_by_line 开：销售只能领本线公海，客户带走名下公海项目只带接手人这条线的，别线留公海；文案按实际带走算。
 * 开关关（默认）：行为与没有这条之前完全一致（同一批用例两态都钉）。测试不碰日历日期、不用真实「今天」。
 */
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
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 领取公海项目 } from "@/lib/project/db";
import { 带走公海项目 } from "@/lib/carry-over-db";
import { 带走说法, 转走项目说法 } from "@/lib/carry-over";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 内贸销管: 人, 内贸销售: 人, 外贸销售: 人, 没线销售: 人;

const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 设开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };

let 序号 = 0;
/** 客户公海里的客户（标签 = bizLine），名下挂 项目标签们 各一个线索公海项目 */
const 公海客户带项目 = async (客户标签: string, 项目标签们: string[]) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: 客户标签 } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  const 项目们: { id: string; 标签: string }[] = [];
  for (const 标签 of 项目标签们) {
    const p = await prisma.project.create({ data: { name: `公海项目${序号}-${标签}`, customerId: c.id, ownerId: "", creatorId: 内贸销售.id, pooledAt: new Date(), bizLine: 标签 } });
    项目们.push({ id: p.id, 标签 });
  }
  return { c, 项目们 };
};
/** 客户不在客户公海（归外贸销售以外的人，这里归内贸销管），名下挂几个线索公海项目：单独领项目用 */
const 线索公海项目们 = async (标签们: string[]) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 内贸销管.id, bizLine: "内贸" } });
  const 出: { id: string; 标签: string }[] = [];
  for (const 标签 of 标签们) {
    const p = await prisma.project.create({ data: { name: `线索公海项目${序号}-${标签}`, customerId: c.id, ownerId: "", creatorId: 内贸销管.id, pooledAt: new Date(), bizLine: 标签 } });
    出.push({ id: p.id, 标签 });
  }
  return 出;
};
const 项目在公海 = async (id: string) => !!(await prisma.project.findUniqueOrThrow({ where: { id } })).pooledAt;
const 在客户公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  内贸销管 = await 造人("nm", "内贸销管", "SALES", "sales_mgr", "内贸");
  内贸销售 = await 造人("ns", "内贸销售", "SALES", "sales", "内贸");
  外贸销售 = await 造人("ws", "外贸销售", "SALES", "sales", "外贸");
  没线销售 = await 造人("xs", "没线销售", "SALES", "sales", null);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("① 领取：开关开时只能领本线公海", () => {
  it("开：内贸销售领别线（外贸）公海客户被拦、还在公海；领本线成功", async () => {
    await 设开关(true);
    const 别 = await 公海客户带项目("外贸", []);
    const 本 = await 公海客户带项目("内贸", []);
    const r = await 以(内贸销售, () => 领取([别.c.id]));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是内贸线的") });
    expect(await 在客户公海(别.c.id)).toBe(true);
    expect(await 以(内贸销售, () => 领取([本.c.id]))).toMatchObject({ ok: true, updated: 1 });
  });
  it("开：领别线公海项目被拦；本线项目领得到；没设业务线的人不限", async () => {
    await 设开关(true);
    const [外项, 内项] = await 线索公海项目们(["外贸", "内贸"]);
    const r = await 以(内贸销售, () => 领取公海项目(内贸销售, 外项.id));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是内贸线的") });
    expect(await 项目在公海(外项.id)).toBe(true);
    expect((await 以(内贸销售, () => 领取公海项目(内贸销售, 内项.id))).ok).toBe(true);
    expect((await 以(没线销售, () => 领取公海项目(没线销售, 外项.id))).ok).toBe(true);
  });
  it("关（默认）：别线客户、别线项目照旧能领（与没有这条之前一致）", async () => {
    const 别 = await 公海客户带项目("外贸", ["外贸"]);
    expect(await 以(内贸销售, () => 领取([别.c.id]))).toMatchObject({ ok: true, updated: 1 });
    const [外项] = await 线索公海项目们(["外贸"]);
    expect((await 以(内贸销售, () => 领取公海项目(内贸销售, 外项.id))).ok).toBe(true);
  });
});

describe("② 领取 / 分配：客户带走名下公海项目只带本线", () => {
  it("开：内贸销售领客户，名下内贸项目带走、外贸项目留公海且外贸销售能单独领", async () => {
    await 设开关(true);
    const { c, 项目们 } = await 公海客户带项目("内贸", ["内贸", "外贸"]);
    const r = await 以(内贸销售, () => 领取([c.id]));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    expect(await 项目在公海(项目们[0].id)).toBe(false);
    expect(await 项目在公海(项目们[1].id)).toBe(true);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目们[0].id } })).ownerId).toBe(内贸销售.id);
    // 横幅按实际带走算：带了 1 个，另有 1 个留公海
    if (r.ok) { expect(r.带走?.留公海).toBe(1); expect(带走说法(r.带走)).toContain("另有 1 个别线公海项目留在公海"); }
    // 别线（外贸）项目仍能被外贸销售单独领（客户已有负责人也不挡）
    expect((await 以(外贸销售, () => 领取公海项目(外贸销售, 项目们[1].id))).ok).toBe(true);
  });
  it("开：销管分配给内贸销售，只带本线，别线留公海；0 带走时留公海单独一句", async () => {
    await 设开关(true);
    const { c, 项目们 } = await 公海客户带项目("内贸", ["外贸", "外贸"]);
    const r = await 以(内贸销管, () => 分配公海([c.id], 内贸销售.id));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    for (const p of 项目们) expect(await 项目在公海(p.id)).toBe(true);
    expect(await 在客户公海(c.id)).toBe(false);
    if (r.ok) { expect(r.带走?.留公海).toBe(2); expect(带走说法(r.带走)).toContain("名下 2 个别线公海项目留在公海，没有随客户带走"); }
  });
  it("关：同样的分配，名下公海项目全带走（与 main 一致）", async () => {
    const { c, 项目们 } = await 公海客户带项目("内贸", ["内贸", "外贸"]);
    expect(await 以(内贸销管, () => 分配公海([c.id], 内贸销售.id))).toMatchObject({ ok: true, updated: 1 });
    for (const p of 项目们) expect(await 项目在公海(p.id)).toBe(false);
  });
  it("开：接手人没设业务线不筛（全带）；开关开 + 带走公海项目 直接调用同口径", async () => {
    await 设开关(true);
    const { c, 项目们 } = await 公海客户带项目("内贸", ["内贸", "外贸"]);
    await prisma.customerPool.delete({ where: { customerId: c.id } });
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 没线销售.id } });
    const 带 = await prisma.$transaction((tx) => 带走公海项目(tx, [c.id], 没线销售.id, 没线销售.id));
    expect(带.sort()).toEqual(项目们.map((p) => p.id).sort());
  });
  it("开：带走公海项目直接调用，留数记别线个数", async () => {
    await 设开关(true);
    const { c, 项目们 } = await 公海客户带项目("内贸", ["内贸", "外贸"]);
    await prisma.customerPool.delete({ where: { customerId: c.id } });
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 内贸销售.id } });
    const 留数 = { 留公海: 0 };
    const 带 = await prisma.$transaction((tx) => 带走公海项目(tx, [c.id], 内贸销售.id, 内贸销售.id, undefined, null, undefined, undefined, 留数));
    expect(带).toEqual([项目们[0].id]);
    expect(留数.留公海).toBe(1);
  });
});

describe("③ 文案：按实际带走算", () => {
  it("转让框：0 带走只说留公海；有带走另补一句；关着（没有留公海）与原来完全一致", () => {
    expect(转走项目说法({ 项目数: 0, 项目: [], 留公海: 2 })).toMatchObject({ 标题: expect.stringContaining("留在公海"), 行: [] });
    expect(转走项目说法({ 项目数: 1, 项目: [{ name: "甲", 客户: "乙" }], 留公海: 2 })).toMatchObject({ 标题: "会一起转走的 1 个项目", 留公海: "另有 2 个别线公海项目留在公海，不随客户转" });
    expect(转走项目说法({ 项目数: 0, 项目: [] })).toBeNull();
    expect(转走项目说法({ 项目数: 1, 项目: [{ name: "甲", 客户: "乙" }] })).not.toHaveProperty("留公海");
    expect(带走说法({ 计划和待办: 0, 商机: 0, 项目: 1 })).toBe("，连同 1 个项目");
  });
});
