/**
 * E-604 三：
 *   1. 导入的线索、负责人没记过有效沟通就手动放回公海 → 项目带 poolTagAt（= pooledAt）「导入后未沟通即放回」小标
 *   2. 回收原因选「客户主动终止」：说明必填、去空白后不少于 20 字（服务端判）；不再要求有沟通记录
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 放回公海 } from "@/lib/project/db";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 选的原因 } from "@/lib/enterprise/dict";
import { 导入未沟通放回标回填 } from "@/lib/project/import-history-db";

type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 乙: 人;
let 序 = 0;
const 够 = `客户主动终止：${"客户电话里说今年不做了，周一上午说的".padEnd(20, "。")}`;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string) {
  序++;
  return (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
}
async function 项目(ownerId: string, customerId: string, 补: Record<string, unknown> = {}) {
  return (await prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId, ...补 } })).id;
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 项目of = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });
const 带标 = (p: { poolTagAt: Date | null; pooledAt: Date | null }) => !!p.poolTagAt && !!p.pooledAt && p.poolTagAt.getTime() === p.pooledAt.getTime();
const 记沟通 = (customerId: string, ownerId: string, 补: Record<string, unknown> = {}) =>
  prisma.followUp.create({ data: { type: "PHONE", title: "电话沟通", content: "和客户电话聊了报价和交付时间，客户要内部再商量", customerId, ownerId, ...补 } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
  当(乙);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("客户主动终止：说明不少于 20 字", () => {
  it("边界：19 字拒、20 字过、全空格拒、只写项名拒；前后空白去掉再存", async () => {
    expect(await 选的原因("recycle", `客户主动终止：${"字".repeat(19)}`)).toMatchObject({ ok: false, error: expect.stringContaining("20") });
    expect(await 选的原因("recycle", `客户主动终止：${"字".repeat(20)}`)).toEqual({ ok: true, 值: `客户主动终止：${"字".repeat(20)}` });
    expect(await 选的原因("recycle", `客户主动终止：${" ".repeat(30)}`)).toMatchObject({ ok: false });
    expect(await 选的原因("recycle", "客户主动终止")).toMatchObject({ ok: false, error: expect.stringContaining("20") });
    expect(await 选的原因("recycle", `客户主动终止：  ${"字".repeat(20)}  `)).toEqual({ ok: true, 值: `客户主动终止：${"字".repeat(20)}` });
    // 中间夹空格不算字：10 个字 + 10 个空格 = 10 字
    expect(await 选的原因("recycle", `客户主动终止：${"字 ".repeat(10)}`)).toMatchObject({ ok: false });
    // 别的原因照旧；这条只管回收原因
    expect(await 选的原因("recycle", "超时未跟进")).toEqual({ ok: true, 值: "超时未跟进" });
  });

  it("入口一、客户放回公海（单个 / 批量同一个动作）：没写够拒、写够过，且不要求有沟通记录", async () => {
    const c = await 客户(乙.id);
    await 项目(乙.id, c);
    expect(await 放进公海([c], "客户主动终止")).toMatchObject({ ok: false, error: expect.stringContaining("20") });
    expect(await 放进公海([c], `客户主动终止：${"字".repeat(19)}`)).toMatchObject({ ok: false });
    expect(await raw.followUp.count({ where: { customerId: c } })).toBe(0);
    expect(await 放进公海([c], 够)).toMatchObject({ ok: true, updated: 1 });
    expect((await raw.customerPool.findUniqueOrThrow({ where: { customerId: c } })).reason).toBe(`回收原因：${够}`);
  });

  it("入口二、项目放回公海：没写够拒、写够过", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p, "客户主动终止")).toMatchObject({ ok: false, error: expect.stringContaining("20") });
    expect(await 放回公海(乙, p, `客户主动终止：${" ".repeat(25)}`)).toMatchObject({ ok: false });
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
  });
});

describe("导入后未沟通即放回小标", () => {
  it("导入的 + 没沟通：项目放回带标；放进公海（客户带项目）也带标", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(true);
    const c2 = await 客户(乙.id);
    const p2 = await 项目(乙.id, c2, { importedAt: new Date("2026-11-01T00:00:00Z") });
    expect(await 放进公海([c2], 够)).toMatchObject({ ok: true });
    expect(带标(await 项目of(p2))).toBe(true);
  });

  it("有有效沟通不带；乙在这位客户上记了沟通就不标，别人记的不算", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 记沟通(c, 乙.id);
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(false);
    const c2 = await 客户(乙.id);
    const p2 = await 项目(乙.id, c2, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 记沟通(c2, 老板.id);
    expect(await 放回公海(乙, p2, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p2))).toBe(true);
  });

  it("任务 / 提醒不算有效沟通：照样标", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 记沟通(c, 乙.id, { type: "TASK", title: "跟进任务" });
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(true);
  });

  it("非导入的不带", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("被领走再进公海（pooledAt 变了）：旧标自动失效", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 放回公海(乙, p, 够);
    const 标 = (await 项目of(p)).poolTagAt!;
    await raw.project.update({ where: { id: p }, data: { pooledAt: new Date(标.getTime() + 86400000) } });
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("回填：默认不写（只给名单）；开了开关才写，可重跑", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 放回公海(乙, p, 够);
    await raw.project.update({ where: { id: p }, data: { poolTagAt: null } }); // 假装是小标上线前放回的
    const 空 = await 导入未沟通放回标回填({ dryRun: true });
    expect(空).toMatchObject({ 该标: 1, 已标: 0, 名单: [p] });
    expect((await 导入未沟通放回标回填()).开关).toBe(false);
    expect(带标(await 项目of(p))).toBe(false);
    vi.stubEnv("CRM_POOL_TAG_BACKFILL", "1");
    await 导入未沟通放回标回填();
    expect(带标(await 项目of(p))).toBe(true);
    expect(await 导入未沟通放回标回填()).toMatchObject({ 已标: 1, 名单: [] });
  });
});
