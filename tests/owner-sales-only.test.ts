/**
 * 已分出的客户 / 项目，负责人只能是销售（T-0226，E-1107 第 19、20 题）：每个写入口一条「拒绝非销售」+ 一条「销售放行」。
 * 已分出 = 项目没删、不在公海（公海分配另算）、不是待分配、没结局、不停在 线索 · 潜客培育。数据全是编的。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 编辑项目, 领取项目 } from "@/app/(app)/projects/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 待确认 } from "@/lib/enterprise/handover-db";
import { 分出后只能销售话, 客户分出后只能销售话, 交接分出后只能销售, 客户分出后只能销售, 项目分出后只能销售, 是已分出的项目 } from "@/lib/enterprise/owner-sales-only";
import { 同名们 } from "@/lib/project/stage-dict";
import { 潜客培育们, 跑核查 } from "../scripts/check-owner-sales-only.mjs";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售甲: 人, 销售乙: 人, 市管甲: 人, 市管乙: 人, 总理: 人;
const ids: Record<string, string> = {};

const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } }); // 1212A-70：接手人要有业务线，这份用例只测分出后只能销售，统一内贸
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 建客户 = (key: string, owner: string, 项目: { 阶段: "分出" | "培育" | "公海"; owner?: string }[]) =>
  prisma.customer.create({ data: { name: `客户${key}`, phone: "", salesOwnerId: owner } }).then(async (c) => {
    ids[`c${key}`] = c.id;
    for (const [i, p] of 项目.entries()) {
      const 行 = await prisma.project.create({ data: {
        name: `项目${key}${i}`, customerId: c.id, ownerId: p.owner ?? owner, creatorId: owner,
        ...(p.阶段 === "培育" ? { phase: "线索", node: "潜客培育" } : { phase: "商机", node: "痛点挖掘" }),
        ...(p.阶段 === "公海" ? { pooledAt: new Date(0) } : {}),
      } });
      ids[`p${key}${i}`] = 行.id;
    }
    return c;
  });

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  管 = await 造人("dir", "ADMIN", "director");
  销售甲 = await 造人("s1", "SALES", "sales");
  销售乙 = await 造人("s2", "SALES", "sales_mgr");
  市管甲 = await 造人("m1", "SALES", "marketing_mgr");
  市管乙 = await 造人("m2", "SALES", "marketing_mgr");
  总理 = await 造人("ld", "SALES", "director");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await 建客户("A", 销售甲.id, [{ 阶段: "分出" }]); // 批量转让
  await 建客户("B", 销售甲.id, [{ 阶段: "分出" }]); // 批量转让放行（转给销售）
  await 建客户("C", 销售甲.id, [{ 阶段: "分出" }]); // 就地改负责人
  await 建客户("D", 销售甲.id, [{ 阶段: "分出" }]); // 编辑项目负责人
  await 建客户("E", 销售甲.id, [{ 阶段: "分出" }]); // 编辑项目放行
  await 建客户("F", 市管甲.id, [{ 阶段: "培育" }]); // 市场自己培育中：转给另一位市场成员放行
  await 建客户("H", 销售甲.id, [{ 阶段: "分出" }]); // 申请移交 / 确认
  await prisma.customer.create({ data: { name: "客户G", phone: "", salesOwnerId: 销售甲.id, pool: { create: { reason: "手动" } } } }).then(async (c) => {
    ids.cG = c.id;
    ids.pG0 = (await prisma.project.create({ data: { name: "公海项目", customerId: c.id, ownerId: 销售甲.id, creatorId: 销售甲.id, phase: "商机", node: "痛点挖掘", pooledAt: new Date(0) } })).id;
  });
  await 建客户("I", 销售甲.id, [{ 阶段: "公海" }, { 阶段: "公海" }]); // 公海项目分配 / 领取
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("口径纯函数", () => {
  it("潜客培育不算已分出，待分配 / 公海 / 有结局 / 已删也不算", () => {
    const 基 = { phase: "商机", node: "痛点挖掘", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null };
    expect(是已分出的项目(基)).toBe(true);
    expect(是已分出的项目({ ...基, phase: "线索", node: "潜客培育" })).toBe(false);
    expect(是已分出的项目({ ...基, phase: "线索", node: "线索验证" })).toBe(true);
    expect(是已分出的项目({ ...基, awaitAssignAt: new Date(0) })).toBe(false);
    expect(是已分出的项目({ ...基, pooledAt: new Date(0) })).toBe(false);
    expect(是已分出的项目({ ...基, result: "丢单" })).toBe(false);
    expect(是已分出的项目({ ...基, deletedAt: new Date(0) })).toBe(false);
  });
  it("check 脚本的潜客培育名单和服务端同名们一致", () => {
    expect([...潜客培育们].sort()).toEqual([...同名们("潜客培育")].sort());
  });
});

describe("各写入口：已分出的记录拒绝非销售负责人，销售放行", () => {
  it("批量转让 / 单个转让（assignSalesOwner）", async () => {
    const 拒 = await 以(管, () => assignSalesOwner([ids.cA], 市管乙.id, null, undefined, { 说明: "客户原话摘要" }));
    expect(拒).toMatchObject({ ok: false, error: 客户分出后只能销售话 });
    expect((await prisma.customer.findUnique({ where: { id: ids.cA } }))?.salesOwnerId).toBe(销售甲.id);
    const 过 = await 以(管, () => assignSalesOwner([ids.cB], 销售乙.id, null, undefined, { 说明: "客户原话摘要" }));
    expect(过.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: ids.cB } }))?.salesOwnerId).toBe(销售乙.id);
  });
  it("还在潜客培育的客户（市场自己跟）转给另一位市场成员：不拦", async () => {
    // 后面还有转让规矩的别的挡（市场接手等），这里只认「分出后只能销售」这一道不拦它
    const r = await 以(管, () => assignSalesOwner([ids.cF], 市管乙.id, null, undefined, { 说明: "客户原话摘要" }));
    expect((r as { error?: string }).error ?? "").not.toBe(客户分出后只能销售话);
    // 直接调用「分出后只能销售」那道：它不拦（cF 没有已分出的项目），所以转让没被分出后只能销售挡住
    expect(await 客户分出后只能销售(市管乙.id, [ids.cF])).toBeNull();
    // 实测：这次转让整体放行（没有别的挡拦它），没有报错
    expect(r.ok).toBe(true);
    expect((r as { error?: string }).error).toBeUndefined();
  });
  it("客户页 / 列表就地改负责人（patchCustomer）", async () => {
    // 企业版换负责人一律走「转让」，就地改在更前面就拒了（12-22）；这里只核：改不动、负责人没变（分出后只能销售那道是它后面的兜底）
    const 拒 = await 以(管, () => patchCustomer(ids.cC, "salesOwnerId", 市管乙.id));
    expect(拒).toMatchObject({ ok: false, error: "换负责人请用「转让」，要填原因" });
    const 过 = await 以(管, () => patchCustomer(ids.cC, "salesOwnerId", 销售乙.id));
    expect(过).toMatchObject({ ok: false, error: "换负责人请用「转让」，要填原因" });
    expect((await prisma.customer.findUnique({ where: { id: ids.cC } }))?.salesOwnerId).toBe(销售甲.id);
  });
  it("项目详情编辑负责人（编辑项目）", async () => {
    const 拒 = await 以(管, () => 编辑项目(ids.pD0, { ownerId: 市管乙.id }));
    expect(拒).toMatchObject({ ok: false, error: 分出后只能销售话 });
    expect((await prisma.project.findUnique({ where: { id: ids.pD0 } }))?.ownerId).toBe(销售甲.id);
    const 过 = await 以(管, () => 编辑项目(ids.pE0, { ownerId: 销售乙.id }));
    expect(过.ok).toBe(true);
  });
  it("公海分配（客户、项目）", async () => {
    const 拒客 = await 以(管, () => 分配公海([ids.cG], 市管乙.id));
    expect(拒客).toMatchObject({ ok: false, error: 客户分出后只能销售话 });
    const 拒项 = await 以(管, () => 分配公海项目([ids.pI0], 市管乙.id));
    expect(拒项).toMatchObject({ ok: false, error: 分出后只能销售话 });
    const 过 = await 以(管, () => 分配公海项目([ids.pI0], 销售乙.id));
    expect(过.ok).toBe(true);
  });
  it("领取公海项目（总管理只有条线总管理一个角色，不是销售）", async () => {
    const 拒 = await 以(总理, () => 领取项目(ids.pI1));
    expect(拒).toMatchObject({ ok: false, error: 分出后只能销售话 });
    const 过 = await 以(销售乙, () => 领取项目(ids.pI1));
    expect(过.ok).toBe(true);
  });
  it("交接确认（转让申请移交 / 离职交接共用）：接手人不是销售就拒，改接手人、发起前核同一道", async () => {
    const h = await prisma.entHandover.create({ data: { kind: "转让", way: null, fromUserId: 销售甲.id, toUserId: 市管乙.id, byUserId: 销售甲.id, customerIds: JSON.stringify([ids.cH]), projectIds: "[]", status: 待确认, counts: "{}" } });
    const 拒 = await 以(市管乙, () => 确认交接(h.id));
    expect(拒).toMatchObject({ ok: false });
    expect(String((拒 as { error: string }).error)).toContain(客户分出后只能销售话);
    expect(await 交接分出后只能销售(市管乙.id, { 客户: [ids.cH] })).toBe(客户分出后只能销售话);
    expect(await 交接分出后只能销售(市管乙.id, { 名下全部: 销售甲.id })).toBe(分出后只能销售话);
    expect(await 交接分出后只能销售(销售乙.id, { 客户: [ids.cH], 名下全部: 销售甲.id })).toBeNull();
  });
  it("导入改负责人 / 离职转交共用的两个判定函数（事务内）", async () => {
    await prisma.$transaction(async (tx) => {
      expect(await 项目分出后只能销售(市管乙.id, [ids.pH0], tx)).toBe(分出后只能销售话);
      expect(await 客户分出后只能销售(市管乙.id, [ids.cH], tx)).toBe(客户分出后只能销售话);
      expect(await 项目分出后只能销售(销售乙.id, [ids.pH0], tx)).toBeNull();
      expect(await 客户分出后只能销售(销售乙.id, [ids.cH], tx)).toBeNull();
    });
  });
});

describe("check 脚本（只读）", () => {
  let dir = "";
  afterAll(() => dir && rmSync(dir, { recursive: true, force: true }));
  it("造一条违规，脚本数得出来、退出码 1、不改库", async () => {
    // 手造一条已存在的违规：已分出项目的负责人是市管（走库直写，绕过守卫）
    await prisma.project.update({ where: { id: ids.pD0 }, data: { ownerId: 市管乙.id } });
    dir = mkdtempSync(path.join(os.tmpdir(), "owner-sales-"));
    const 库 = path.join(dir, "v.db");
    const 源 = new DatabaseSync(process.env.DATABASE_URL?.replace(/^file:/, "") ?? "");
    源.exec(`VACUUM INTO '${库.replaceAll("'", "''")}'`);
    源.close();
    const db = new DatabaseSync(库, { readOnly: true });
    const 结果 = 跑核查(db);
    db.close();
    expect(结果.find((r: { 键: string }) => r.键 === "已分出项目负责人不是销售")?.ids).toContain(ids.pD0);
    let 码 = 0;
    try { execFileSync(process.execPath, ["--no-warnings", path.resolve(__dirname, "../scripts/check-owner-sales-only.mjs"), 库], { stdio: "pipe" }); } catch (e) { 码 = (e as { status: number }).status; }
    expect(码).toBe(1);
  });
});
