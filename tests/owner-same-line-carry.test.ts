/**
 * 1212A-70b 5：转让带走名下对象——别线的项目不带走、留在原负责人名下，结果里说清留下几个；公海项目只带接手人本线的（不看「公海按业务线」开关）。
 * 数据全是编的，不依赖真实今天。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
import { assignSalesOwner, 转走项目预览of } from "@/app/(app)/customers/actions";
import { 带走说法 } from "@/lib/carry-over";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 内甲: 人, 内乙: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  管 = await 造人("dir", "ADMIN", "director", null);
  内甲 = await 造人("n1", "SALES", "sales", "内贸");
  内乙 = await 造人("n2", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 认 = (种: "客户" | "项目", id: string, 原线: "内贸" | "外贸") => ({ 种, id, 原负责人: 内甲.id, 原线, 新线: "内贸" as const });

describe("纯说法", () => {
  it("留别线：说清留下几个；和带走的、留公海的拼在一起不乱", () => {
    expect(带走说法({ 计划和待办: 0, 商机: 0, 项目: 2, 留别线: 1 })).toBe("，连同 2 个项目，另有 1 个别线项目不是接手人这条线的，留在原负责人名下，没有随客户带走");
    expect(带走说法({ 计划和待办: 0, 商机: 0, 项目: 0, 留别线: 2 })).toContain("名下 2 个别线项目");
    expect(带走说法({ 计划和待办: 0, 商机: 0, 项目: 1 })).toBe("，连同 1 个项目");
  });
});

describe("转让带走：别线项目留下", () => {
  it("同线客户名下有外贸项目：要确认，确认后跟着走、改成确认的线；公海里的外贸项目留在公海（不看公海按业务线开关）", async () => {
    const c = await prisma.customer.create({ data: { name: "客户带", phone: "", salesOwnerId: 内甲.id, bizLine: "内贸" } });
    const 内 = await prisma.project.create({ data: { name: "内项目", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
    const 外 = await prisma.project.create({ data: { name: "外项目", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "外贸", phase: "商机", node: "痛点挖掘" } });
    const 海外 = await prisma.project.create({ data: { name: "海外项目", customerId: c.id, ownerId: "", creatorId: 内甲.id, bizLine: "外贸", phase: "线索", node: "潜客培育", pooledAt: new Date(0) } });
    // T-1752：别线项目不再留下。不带确认一行不写；确认了跟着走
    expect((await 以(管, () => assignSalesOwner([c.id], 内乙.id, null, undefined, { 说明: "摘要" }))).ok).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.ownerId).toBe(内甲.id);
    const r = await 以(管, () => assignSalesOwner([c.id], 内乙.id, null, undefined, { 说明: "摘要", 确认: [认("客户", c.id, "内贸"), 认("项目", 内.id, "内贸"), 认("项目", 外.id, "外贸")] }));
    expect(r.ok).toBe(true);
    expect((await prisma.customer.findUnique({ where: { id: c.id } }))?.salesOwnerId).toBe(内乙.id);
    expect((await prisma.project.findUnique({ where: { id: 内.id } }))?.ownerId).toBe(内乙.id);
    expect(await prisma.project.findUnique({ where: { id: 外.id } })).toMatchObject({ ownerId: 内乙.id, bizLine: "内贸" });
    expect((await prisma.project.findUnique({ where: { id: 海外.id } }))?.pooledAt).not.toBeNull();
    expect((r as { 带走?: { 留别线?: number; 留公海?: number } }).带走).toMatchObject({ 项目: 2, 留公海: 1 });
    expect((r as { 带走?: { 留别线?: number } }).带走?.留别线 ?? 0).toBe(0);
  });

  it("1212A-70c 转让框预览：不带确认时别线单独数；带确认时和真转逐个对上", async () => {
    const c = await prisma.customer.create({ data: { name: "客户预览", phone: "", salesOwnerId: 内甲.id, bizLine: "内贸" } });
    const 一 = await prisma.project.create({ data: { name: "预览内一", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
    const 二 = await prisma.project.create({ data: { name: "预览内二", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
    const 外 = await prisma.project.create({ data: { name: "预览外", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "外贸", phase: "商机", node: "痛点挖掘" } });
    const 预 = await 以(管, () => 转走项目预览of([c.id], 内乙.id, true));
    expect(预.项目数).toBe(2);
    expect(预.留别线).toBe(1);
    expect(预.项目.map((x) => x.name).sort()).toEqual(["预览内一", "预览内二"]);
    const 认后 = await 以(管, () => 转走项目预览of([c.id], 内乙.id, true, { 确认: true }));
    expect(认后.留别线).toBeUndefined();
    const r = await 以(管, () => assignSalesOwner([c.id], 内乙.id, null, undefined, { 说明: "摘要", 确认: [认("客户", c.id, "内贸"), 认("项目", 一.id, "内贸"), 认("项目", 二.id, "内贸"), 认("项目", 外.id, "外贸")] }));
    expect(r.ok).toBe(true);
    const 实 = (r as { 带走?: { 项目?: number; 留别线?: number } }).带走;
    expect(认后.项目数).toBe(3);
    expect(实?.项目).toBe(认后.项目数);
    const 归 = await prisma.project.findMany({ where: { customerId: c.id, ownerId: 内乙.id }, select: { name: true } });
    expect(认后.项目.map((x) => x.name).sort()).toEqual(归.map((x) => x.name).sort());
    expect(实?.留别线 ?? 0).toBe(0);
  });

  it("预览：接手人没挑（空）= 不筛线，别线项目也计入、不写留别线；挑了同线接手人 = 排掉别线", async () => {
    const c = await prisma.customer.create({ data: { name: "客户未挑", phone: "", salesOwnerId: 内甲.id, bizLine: "内贸" } });
    await prisma.project.create({ data: { name: "未挑内", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
    await prisma.project.create({ data: { name: "未挑外", customerId: c.id, ownerId: 内甲.id, creatorId: 内甲.id, bizLine: "外贸", phase: "商机", node: "痛点挖掘" } });
    const 未挑 = await 以(管, () => 转走项目预览of([c.id], "", true));
    expect(未挑.项目数).toBe(2);
    expect(未挑.留别线).toBeUndefined();
    const 挑了 = await 以(管, () => 转走项目预览of([c.id], 内乙.id, true));
    expect(挑了.项目数).toBe(1);
    expect(挑了.留别线).toBe(1);
  });
});
