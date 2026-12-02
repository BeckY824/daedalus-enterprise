/**
 * SQLite 参数上限（P2029）第二类：`in` 超 999 个值、同一句里又有字段级 `not:` / `notIn` / 带 not 的 OR，Prisma 不会自己拆批（12-01 复核，Prisma 6.16.2）。
 * 真实形状：一位销售名下 1200 个客户（线上最多 1811 个），客户上挂在推项目，走 转客户预览 / 离职交接分拣 / 持有数。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 看全部 } from "@/lib/team-scope";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 数转走的项目, 数进手的持有项目, 分配带走的同事项目 } from "@/lib/carry-over-db";
import { 停用分拣 } from "@/lib/offboard-db";
import { 离职带走待分配通知 } from "@/lib/enterprise/notice-sources";

const N = 1200;
let 总管: string, 甲: string, 乙: string, 停用同事: string;
let 客户ids: string[];

const 造人 = async (key: string, role: string, bizRole: string, active = true) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return u.id;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  甲 = await 造人("jia", "SALES", "sales");
  乙 = await 造人("yi", "SALES", "sales");
  停用同事 = await 造人("gone", "SALES", "sales", false);
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ name: `客户${i}`, phone: "", salesOwnerId: 甲 })) });
  客户ids = (await prisma.customer.findMany({ where: { salesOwnerId: 甲 }, select: { id: true } })).map((c) => c.id);
  // 每个客户一个甲自己的在推项目；前 3 个再挂一个同事（乙）在推的、一个已停用同事的
  await prisma.project.createMany({ data: 客户ids.map((customerId, i) => ({ name: `项目${i}`, customerId, ownerId: 甲, creatorId: 甲, phase: "线索", node: "线索验证" })) });
  await prisma.project.createMany({ data: 客户ids.slice(0, 3).flatMap((customerId, i) => [
    { name: `同事项目${i}`, customerId, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" },
    { name: `停用项目${i}`, customerId, ownerId: 停用同事, creatorId: 停用同事, phase: "线索", node: "线索验证" },
  ]) });
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe(`名下 ${N} 个客户（超过 999 个参数）`, () => {
  it("转客户预览（数转走的项目）：不报 P2029，数对", async () => {
    const r = await 以谁的身份(总管, () => 数转走的项目(客户ids, 乙));
    // 甲自己的 N 个 + 停用同事的 3 个随客户走；乙自己的 3 个不算（已是新负责人）
    expect(r.项目数).toBe(N + 3);
  });

  it("转客户预览（受限身份：销售本人，Project 自动带 OR pooledAt not null）：不报 P2029", async () => {
    const r = await 以谁的身份(甲, () => 数转走的项目(客户ids, 乙));
    expect(r.项目数).toBe(N + 3);
  });

  it("持有数（数进手的持有项目）：不报 P2029", async () => {
    const n = await 以谁的身份(总管, () => 数进手的持有项目(客户ids, 乙, { 自己的: true, 同事在推: true, 停用同事: true }));
    expect(n).toBe(N + 3); // 甲自己的 N + 停用同事 3（乙是接手人不算；停用同事的同时算同事在推，按项目去重）
  });

  it("离职交接分拣（转交方式）：不报 P2029，客户、项目分对", async () => {
    const 分 = await 看全部(() => 停用分拣(prisma, 甲, "转交", true));
    expect(分.客户.length).toBe(N);
    expect(分.项目.length).toBe(N + 3); // 甲自己的 N + 停用同事的 3（同事乙在推的留下）
  });

  it("离职交接分拣（公海方式）：不报 P2029", async () => {
    const 分 = await 看全部(() => 停用分拣(prisma, 甲, "公海", true));
    expect(分.进公海客户.length + 分.客户.length).toBe(N);
  });

  it("离职带走待分配通知：同事在 1200 个待分配项目上都看得到，通知链到项目列表（受限身份查可见，不能静默吞 P2029 丢链接）", async () => {
    const 丙 = await 造人("bing", "SALES", "sales");
    // 乙建的 1200 个待分配项目挂在甲的客户上（负责人是乙）：乙看得到
    await prisma.project.createMany({ data: 客户ids.map((customerId, i) => ({ name: `乙待分配${i}`, customerId, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证", awaitAssignAt: new Date() })) });
    const ids = (await prisma.project.findMany({ where: { ownerId: 乙, awaitAssignAt: { not: null } }, select: { id: true, customerId: true } }));
    await 离职带走待分配通知(甲, 丙, ids.map((p) => ({ id: p.id, 原: 乙, customerId: p.customerId })));
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 乙, kind: "交接" } });
    expect(通知.link).toBe("/projects");
  });
});

describe("「除了」名单达到 1000 个（id notIn 会 P2029）", () => {
  const 除了数 = 1000;
  const 取除了 = async () => (await prisma.project.findMany({ where: { ownerId: 甲 }, orderBy: { id: "asc" }, take: 除了数, select: { id: true } })).map((p) => p.id);

  it("转客户预览（数转走的项目）：除了 1000 个不报 P2029，数和列表对", async () => {
    const 除了 = await 取除了();
    const r = await 以谁的身份(总管, () => 数转走的项目(客户ids, 乙, 除了));
    expect(r.项目数).toBe(N + 3 - 除了数);
    expect(r.项目.length).toBeGreaterThan(0);
    // 列出来的一个都不在「除了」里（名字对不上 id，这里按名字集合核）
    const 除了名 = new Set((await prisma.project.findMany({ where: { id: { in: 除了.slice(0, 500) } }, select: { name: true } })).map((p) => p.name));
    for (const p of r.项目) expect(除了名.has(p.name)).toBe(false);
  });

  it("持有数（数进手的持有项目）：除了 1000 个不报 P2029，数对", async () => {
    const 除了 = await 取除了();
    // 再补 1500 个不存在的 id：名单再长也只该按分段 / 内存处理
    for (let i = 0; i < 1500; i++) 除了.push(`nope-${i}`);
    const n = await 以谁的身份(总管, () => 数进手的持有项目(客户ids, 乙, { 自己的: true, 同事在推: true, 停用同事: true, 除了 }));
    expect(n).toBe(N + 3 - 除了数);
  });

  it("除了不到一段时结果和原来一样（小名单仍走 SQL）", async () => {
    const 除了 = (await 取除了()).slice(0, 10);
    const r = await 以谁的身份(总管, () => 数转走的项目(客户ids, 乙, 除了));
    expect(r.项目数).toBe(N + 3 - 10);
    expect(await 以谁的身份(总管, () => 数进手的持有项目(客户ids, 乙, { 自己的: true, 同事在推: true, 停用同事: true, 除了 }))).toBe(N + 3 - 10);
  });

  it("分配带走的同事项目（A-4）：选中 1200 个项目 + 1200 位客户不报 P2029，只列同事项目、不含选中的", async () => {
    const 选中 = (await prisma.project.findMany({ where: { ownerId: 甲 }, select: { id: true } })).map((p) => p.id);
    expect(选中.length).toBe(N);
    const 客户们 = (await prisma.customer.findMany({ where: { salesOwnerId: 甲 }, select: { id: true, salesOwnerId: true } }));
    const r = await 以谁的身份(总管, () => 分配带走的同事项目(客户们, 总管, 选中));
    // 前 3 个客户上各有乙在推的 + 已停用同事的项目（都不是客户负责人 / 接手人 / 选中的、没结局）：3 位客户的项目随客户走，按持有口径数
    expect(r.项目数).toBeGreaterThan(0);
    expect(r.项目.length).toBeLessThanOrEqual(r.项目数);
    // 选中的是甲自己的项目：预览里一个都不该出现
    expect(r.项目.some((p) => /^项目\d+$/.test(p.name))).toBe(false);
  });

  it("分配带走的同事项目：选中不到一段时结果和大名单一致（小名单仍走 SQL）", async () => {
    const 全 = (await prisma.project.findMany({ where: { ownerId: 甲 }, select: { id: true } })).map((p) => p.id);
    const 客户们 = (await prisma.customer.findMany({ where: { salesOwnerId: 甲 }, select: { id: true, salesOwnerId: true } }));
    const 大 = await 以谁的身份(总管, () => 分配带走的同事项目(客户们, 总管, 全));
    const 小 = await 以谁的身份(总管, () => 分配带走的同事项目(客户们.slice(0, 3), 总管, 全.slice(0, 10)));
    expect(小.项目数).toBe(大.项目数);
  });
});
