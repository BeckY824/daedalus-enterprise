/**
 * E-666 七：无效客户恢复后在公海页被分配，恢复也是分配——计入接手人本月已分、满额同整包指定分配一样拦。
 * 真实形态：客户在客户公海里，标无效后由系统管理员 恢复有效客户（写 pool-restore 审计），再被分配。
 * 入口：分配线索（整包指定）、分配公海（客户行）、分配公海项目（项目行）改；批量 / 单条自动分配被「客户在公海项目不单领」拦，不经这条。
 * 对照：没恢复过的公海分配照旧不计本月已分（11-18 第 2 题）；恢复后被领出公海、项目留在线索公海的不计。
 * F593：公海页分配客户写出的那行带项目号。仍在项目公海的取入池最晚的一条，同一刻取 id 较小的；
 * 没有则用本事务补上的培育项目；没补培育就留空，分配照成功。只分项目行的仍写被分的那条。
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
import { 不设配额key, 本月已分 } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 标无效客户, 恢复有效客户, 分配公海项目 } from "@/app/(app)/pool/actions";
import { 分配线索, 批量自动分配, 设线部门 } from "@/app/(app)/leads/assign-actions";
import { 客户在公海项目不单领提示, 公海规则 } from "@/lib/enterprise/pool-rules";
import { 恢复过要计数 } from "@/lib/enterprise/restore-count";
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 找日 } from "./offhours-clock";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 销售初判, 市场复核 } from "@/lib/project/lead-verify";
import { 待补数们 } from "@/lib/enterprise/invalid-makeup";
import { 放弃资格明细, 不给放弃话 } from "@/lib/enterprise/lead-giveup";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 市场: 人, 外一: 人, 外二: 人;

const 造人 = async (key: string, name: string, role: string, bizRole: string, line: string | null, deptId: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, deptId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
/** 客户公海里的客户 + 名下一个公海项目（线索阶段）；恢复 = 标无效后由系统管理员恢复有效客户（写审计） */
const 公海客户 = async (恢复: boolean) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: "外贸", addrCountry: "美国" } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(Date.now() - 60_000) } });
  const p = await prisma.project.create({ data: { name: `项目${序号}`, customerId: c.id, ownerId: "", creatorId: 市场.id, pooledAt: new Date(), bizLine: "外贸" } });
  if (恢复) {
    expect(await 以(系统管理员, () => 标无效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(系统管理员, () => 恢复有效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
  }
  return { c, p };
};
/** 客户公海里的零项目客户。恢复同 公海客户。项目由用例自己补 */
const 零项目公海 = async (恢复: boolean) => {
  序号 += 1;
  const 占位 = await 无负责人占位Id(prisma);
  const c = await prisma.customer.create({ data: { name: `零项目${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: "外贸", addrCountry: "美国" } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(Date.now() - 60_000) } });
  if (恢复) {
    expect(await 以(系统管理员, () => 标无效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(系统管理员, () => 恢复有效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
  }
  return c;
};
const 记录 = (projectId: string) => prisma.entLeadAssign.findMany({ where: { projectId } });
const 设配额 = (u: 人, quota: number) => prisma.entLeadQuota.upsert({ where: { userId: u.id }, create: { userId: u.id, quota, setById: 系统管理员.id }, update: { quota } });
const 打开配额 = async () => { await setSetting(不设配额key, false); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  const 外贸部 = (await prisma.entDept.create({ data: { name: "外贸事业部" } })).id;
  系统管理员 = await 造人("dir", "系统管理员", "ADMIN", "director", null);
  市场 = await 造人("mkt", "市场", "SALES", "marketing_mgr", null);
  外一 = await 造人("w1", "外贸销售一", "SALES", "sales", "外贸", 外贸部);
  外二 = await 造人("w2", "外贸销售二", "SALES", "sales", "外贸", 外贸部);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  expect(await 以(系统管理员, () => 设线部门({ 内贸: [], 外贸: [外贸部] }))).toEqual({ ok: true });
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("恢复后的分配计入本月已分（E-666 七）", () => {
  it("整包指定分配（分配线索）：恢复过 counted=true、本月已分 +1；没恢复过照旧 counted=false", async () => {
    const 恢 = await 公海客户(true);
    const 没 = await 公海客户(false);
    expect(await 以(系统管理员, () => 分配线索({ projectId: 恢.p.id, toUserId: 外一.id }))).toMatchObject({ ok: true });
    expect((await 记录(恢.p.id))[0]).toMatchObject({ counted: true, toUserId: 外一.id });
    expect(await 本月已分(外一.id)).toBe(1);
    expect(await 以(系统管理员, () => 分配线索({ projectId: 没.p.id, toUserId: 外一.id }))).toMatchObject({ ok: true });
    expect((await 记录(没.p.id))[0]).toMatchObject({ counted: false });
    expect(await 本月已分(外一.id)).toBe(1);
  });

  it("批量自动分配：恢复后的客户在客户公海，被「客户在公海项目不单领」拦，不经计数这一条", async () => {
    const { p } = await 公海客户(true);
    const r = await 以(市场, () => 批量自动分配([p.id], { 项目: true }));
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.every((x) => !x.ok)).toBe(true);
    expect(JSON.stringify(r.结果)).toContain(客户在公海项目不单领提示);
    expect(await 记录(p.id)).toHaveLength(0);
  });

  it("公海页分配客户（分配公海）：恢复过的每人 +1 递进，没恢复过的不计", async () => {
    const a = await 公海客户(true), b = await 公海客户(true), 没 = await 公海客户(false);
    expect(await 以(系统管理员, () => 分配公海([a.c.id, b.c.id], 外一.id))).toMatchObject({ ok: true, updated: 2 });
    expect(await 本月已分(外一.id)).toBe(2);
    expect(await 记录(a.p.id)).toHaveLength(1);
    expect((await 记录(a.p.id))[0]).toMatchObject({ projectId: a.p.id, counted: true, toUserId: 外一.id });
    expect(await 记录(b.p.id)).toHaveLength(1);
    expect(await 以(系统管理员, () => 分配公海([没.c.id], 外二.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await 本月已分(外二.id)).toBe(0);
    expect(await 记录(没.p.id)).toHaveLength(0);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 外二.id } })).toBe(0);
  });

  it("#593：公海页分配恢复过的客户，分配行 projectId 写最近进公海的那条；一条都没有（项目模式开着）就写出公海时补的潜客培育", async () => {
    const 单 = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配公海([单.c.id], 外一.id))).toMatchObject({ ok: true, updated: 1 });
    const 单行 = await prisma.entLeadAssign.findMany({ where: { toUserId: 外一.id, counted: true, leadId: "" } });
    expect(单行).toHaveLength(1);
    expect(单行[0].projectId).toBe(单.p.id);

    const 多 = await 公海客户(true);
    const 早 = new Date(Date.now() - 120_000);
    await prisma.project.update({ where: { id: 多.p.id }, data: { pooledAt: 早 } });
    const 晚的 = await prisma.project.create({ data: { name: `更晚${序号}`, customerId: 多.c.id, ownerId: "", creatorId: 市场.id, pooledAt: new Date(), bizLine: "外贸" } });
    expect(await 以(系统管理员, () => 分配公海([多.c.id], 外二.id))).toMatchObject({ ok: true, updated: 1 });
    const 多行 = await prisma.entLeadAssign.findMany({ where: { toUserId: 外二.id, counted: true, leadId: "" } });
    expect(多行).toHaveLength(1);
    expect(多行[0].projectId).toBe(晚的.id);

    const 零 = await 公海客户(true);
    await prisma.project.delete({ where: { id: 零.p.id } });
    expect(await 以(系统管理员, () => 分配公海([零.c.id], 外二.id))).toMatchObject({ ok: true, updated: 1 });
    // 项目模式开着：零项目客户出公海补一个潜客培育（M-公海-14），分配行补上这个项目号（cfba727d0「公海分配恢复客户时补上项目号」）；只有没补培育时才留空
    const 补的 = await prisma.project.findMany({ where: { customerId: 零.c.id }, select: { id: true } });
    expect(补的).toHaveLength(1);
    const 零行 = await prisma.entLeadAssign.findMany({ where: { toUserId: 外二.id, counted: true, projectId: 补的[0].id } });
    expect(零行).toHaveLength(1);
  });

  it("恢复后分出的线索项目被判无效：占过名额，接手销售记 1 条判无效待补（E-666 七：恢复也是分配，不排除）", async () => {
    const { c, p } = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配公海([c.id], 外一.id))).toMatchObject({ ok: true, updated: 1 });
    expect((await 记录(p.id))[0]).toMatchObject({ projectId: p.id, counted: true, toUserId: 外一.id });
    await prisma.project.update({ where: { id: p.id }, data: { node: "线索验证" } });
    expect((await 待补数们([外一.id])).get(外一.id) ?? 0).toBe(0);
    expect((await 以(外一, () => 销售初判({ id: 外一.id, role: 外一.role }, p.id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }))).ok).toBe(true);
    expect((await 以(市场, () => 市场复核({ id: 市场.id, role: 市场.role }, p.id, false))).ok).toBe(true);
    expect((await 待补数们([外一.id])).get(外一.id) ?? 0).toBe(1);
  });

  it("恢复后分出的项目放弃：「领客户带走公海项目」开着，带走留 pool-claim 痕，判「不是新分配」；关着、项目后来才到他手上时，落到分配行那条（可放弃）", async () => {
    await setSetting(规则.主动放弃.key, true);
    invalidateSettingsCache();
    const 开 = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配公海([开.c.id], 外一.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await 放弃资格明细({ id: 外一.id }, 开.p.id)).toEqual({ 不给: 不给放弃话.不是新分配 });
    const 原 = 公海规则.领客户带走公海里的项目;
    公海规则.领客户带走公海里的项目 = false;
    try {
      const 关 = await 公海客户(true);
      expect(await 以(系统管理员, () => 分配公海([关.c.id], 外二.id))).toMatchObject({ ok: true, updated: 1 });
      expect(await prisma.projectNodeLog.count({ where: { projectId: 关.p.id, kind: "pool-claim" } })).toBe(0);
      expect((await 记录(关.p.id))[0]).toMatchObject({ counted: true, toUserId: 外二.id });
      await prisma.project.update({ where: { id: 关.p.id }, data: { ownerId: 外二.id, pooledAt: null } });
      expect(await 放弃资格明细({ id: 外二.id }, 关.p.id)).toMatchObject({ 资格: { 可: true } });
    } finally {
      公海规则.领客户带走公海里的项目 = 原;
    }
  });

  it("公海页分配项目（分配公海项目）：恢复过的客户整包出公海，记 counted=true 一行；没恢复过不计", async () => {
    const 恢 = await 公海客户(true), 没 = await 公海客户(false);
    expect(await 以(系统管理员, () => 分配公海项目([恢.p.id], 外一.id))).toMatchObject({ ok: true, 分到: [恢.p.id] });
    expect((await 记录(恢.p.id))[0]).toMatchObject({ counted: true, toUserId: 外一.id, slot: "日常" });
    expect(await 以(系统管理员, () => 分配公海项目([没.p.id], 外一.id))).toMatchObject({ ok: true, 分到: [没.p.id] });
    expect(await 记录(没.p.id)).toHaveLength(0);
    expect(await 本月已分(外一.id)).toBe(1);
  });

  it("公海页分配恢复过的客户在休息日 / 夜里做：slot 记当时的时段（事务里同步取时段，公司日历事务前读好）", async () => {
    const 平日 = await 找日(true, "10:00");
    await 存本人接收(外一.id, { 周末假日接收: true }); // 休息日默认不接收，先开
    try {
      for (const [钟, 期望] of [[await 找日(false, "10:00"), "休息日"], [await 找日(true, "23:00"), "夜间"]] as const) {
        设接收时钟(() => 钟);
        const 恢 = await 公海客户(true);
        expect(await 以(系统管理员, () => 分配公海项目([恢.p.id], 外一.id))).toMatchObject({ ok: true, 分到: [恢.p.id] });
        expect((await 记录(恢.p.id))[0]).toMatchObject({ counted: true, slot: 期望 });
      }
    } finally { 设接收时钟(() => 平日); }
  });

  it("公海页一起勾客户行和项目行：恢复过的只记一次", async () => {
    const 恢 = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配公海([恢.c.id], 外一.id, undefined, [恢.p.id]))).toMatchObject({ ok: true });
    expect(await 本月已分(外一.id)).toBe(1);
    expect(await 记录(恢.p.id)).toHaveLength(1);
    expect((await 记录(恢.p.id))[0]).toMatchObject({ projectId: 恢.p.id, counted: true });
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 外一.id, counted: true } })).toBe(1);
  });

  it("满额：整包指定分配、分配公海、分配公海项目都因为他本月分满被拒，什么都没写", async () => {
    await 打开配额();
    await 设配额(外一, 1);
    const 先 = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配线索({ projectId: 先.p.id, toUserId: 外一.id }))).toMatchObject({ ok: true });
    const a = await 公海客户(true), b = await 公海客户(true), c = await 公海客户(true);
    const r1 = await 以(系统管理员, () => 分配线索({ projectId: a.p.id, toUserId: 外一.id }));
    expect(r1).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    const r2 = await 以(系统管理员, () => 分配公海([b.c.id], 外一.id));
    expect(r2).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    expect(await prisma.customerPool.count({ where: { customerId: b.c.id } })).toBe(1);
    expect(await 记录(b.p.id)).toHaveLength(0);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 外一.id } })).toBe(1);
    const r3 = await 以(系统管理员, () => 分配公海项目([c.p.id], 外一.id));
    expect(r3).toMatchObject({ ok: true, 分到: [] });
    expect(JSON.stringify((r3 as { 没分到: unknown }).没分到)).toContain("分满了");
    expect(await prisma.customerPool.count({ where: { customerId: c.c.id } })).toBe(1);
    expect(await 本月已分(外一.id)).toBe(1);
  });

  it("[T-1154] 批量分配公海撞满额整批回滚：话里的「已经分了几条」不算本批刚写又退掉的", async () => {
    await 打开配额();
    await 设配额(外一, 2);
    const 先 = await 公海客户(true);
    expect(await 以(系统管理员, () => 分配线索({ projectId: 先.p.id, toUserId: 外一.id }))).toMatchObject({ ok: true });
    const a = await 公海客户(true), b = await 公海客户(true);
    const r = await 以(系统管理员, () => 分配公海([a.c.id, b.c.id], 外一.id));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("这个月已经分了 1 条，配额 2 条，这一批分不下") });
    expect(await 本月已分(外一.id)).toBe(1);
  });

  it("名下多条项目公海：只记一行，号是入池最晚的；同一刻取 id 较小的", async () => {
    const { c, p } = await 公海客户(true);
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: new Date("2026-01-01T00:00:00.000Z") } });
    const 同一刻 = new Date("2026-06-01T00:00:00.000Z");
    const 晚一 = await prisma.project.create({ data: { name: `晚一${序号}`, customerId: c.id, ownerId: "", creatorId: 市场.id, pooledAt: 同一刻, bizLine: "外贸" } });
    const 晚二 = await prisma.project.create({ data: { name: `晚二${序号}`, customerId: c.id, ownerId: "", creatorId: 市场.id, pooledAt: 同一刻, bizLine: "外贸" } });
    const 应记 = 晚一.id < 晚二.id ? 晚一.id : 晚二.id;
    const 不记 = 应记 === 晚一.id ? 晚二.id : 晚一.id;
    expect(await 以(系统管理员, () => 分配公海([c.id], 外一.id))).toMatchObject({ ok: true, updated: 1 });
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 外一.id, counted: true } })).toBe(1);
    expect((await 记录(应记))[0]).toMatchObject({ projectId: 应记, counted: true, toUserId: 外一.id });
    expect(await 记录(不记)).toHaveLength(0);
    expect(await 记录(p.id)).toHaveLength(0);
    expect(await 本月已分(外一.id)).toBe(1);
  });

  it("零项目补了培育：项目号是培育那条", async () => {
    const c = await 零项目公海(true);
    const r = await 以(系统管理员, () => 分配公海([c.id], 外一.id));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    if (!r.ok) throw new Error(r.error);
    const 培育 = r.带过来?.培育 ?? [];
    expect(培育).toHaveLength(1);
    expect((await 记录(培育[0]))[0]).toMatchObject({ projectId: 培育[0], counted: true, toUserId: 外一.id });
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 外一.id } })).toBe(1);
  });

  it("有项目但不在项目公海、本事务没补培育：项目号留空，分配照成功", async () => {
    const c = await 零项目公海(true);
    await prisma.project.create({ data: { name: `在推${序号}`, customerId: c.id, ownerId: 外二.id, creatorId: 市场.id, bizLine: "外贸" } });
    const r = await 以(系统管理员, () => 分配公海([c.id], 外一.id));
    expect(r).toMatchObject({ ok: true, updated: 1 });
    if (!r.ok) throw new Error(r.error);
    expect(r.带过来?.培育).toBeUndefined();
    expect(await prisma.customerPool.count({ where: { customerId: c.id } })).toBe(0);
    const 行 = await prisma.entLeadAssign.findMany({ where: { toUserId: 外一.id, counted: true } });
    expect(行).toHaveLength(1);
    expect(行[0].projectId).toBeNull();
  });

  it("恢复过要计数：客户不在客户公海就是 false（恢复后被领出公海、项目留在线索公海的不多计）", async () => {
    const { c } = await 公海客户(true);
    expect(await 恢复过要计数(prisma, c.id)).toBe(true);
    await prisma.customerPool.delete({ where: { customerId: c.id } });
    expect(await 恢复过要计数(prisma, c.id)).toBe(false);
  });
});
