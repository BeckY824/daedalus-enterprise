/**
 * T-0875：撤销公海分配后，被误分的人「本月已分」要退回一个（恢复过的客户分配才计数，E-666 七）。
 * 两个入口都走真的服务端动作：客户行（分配公海 / 撤销公海）、项目行整包（分配公海项目 / 撤销公海项目），「按组织看客户」开着。
 * 只退这一次分配写的那行、只退一次；跨月退的是分配那个月；没撤成的一个不退；限额关着也退。人名、客户名都是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = await vi.hoisted(async () => ({
  谁在点: new (await import("node:async_hooks")).AsyncLocalStorage<{ id: string; name: string; role: string }>(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ email: "", title: "", avatar: null, ...mocks.谁在点.getStore() }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { businessDayjs } from "@/lib/business-clock";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key, 本月已分, 月份 } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 标无效客户, 恢复有效客户, 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 号 = 0;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name: `名${key}`, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => mocks.谁在点.run(u, () => 以谁的身份(u.id, fn));
const 成 = <R extends { ok: boolean }>(r: R) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<R, { ok: true }>; };

/** 客户公海里的客户（有进公海留痕）；有项目 = 名下一条公海项目；恢复 = 标过无效又恢复，分配要计数 */
/** 无留痕 = 导入时就没负责人、直接进公海：只有公海那一行，没有 pool-release；分配方式 = 客户原来的分配方式 */
const 公海客户 = async ({ 恢复 = true, 有项目 = true, 无留痕 = false, 分配方式 = null as string | null } = {}) => {
  号 += 1;
  const 占位 = await 无负责人占位Id(raw);
  const at = new Date(Date.now() - (无留痕 ? 20 * 86_400_000 : 60_000));
  const c = await raw.customer.create({ data: { name: `机密客户${号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: 占位, bizLine: "外贸", addrCountry: "美国", assignWay: 分配方式 } });
  if (!无留痕) await raw.customerOwnerLog.create({ data: { customerId: c.id, userId: 市场.id, fromOwnerId: 市场.id, toOwnerId: 占位, kind: "pool-release", at } });
  await raw.customerPool.create({ data: { customerId: c.id, reason: "手动", at } });
  const p = 有项目 ? (await raw.project.create({ data: { name: `项目${号}`, customerId: c.id, ownerId: "", creatorId: 市场.id, pooledAt: at, bizLine: "外贸" } })).id : "";
  if (恢复) {
    expect(await 以(总管, () => 标无效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(总管, () => 恢复有效客户([c.id]))).toMatchObject({ ok: true, updated: 1 });
  }
  return { c: c.id, p, at };
};
const 分客户 = async (cs: string[], 给 = 甲) => {
  const r = 成(await 以(总管, () => 分配公海(cs, 给.id)));
  return (只: string[] = cs) => 以(总管, () => 撤销公海("分配", (r.原负责人 ?? []).filter((x) => 只.includes(x.id)), r.带过来, 给.id, r.公海项目));
};
const 分项目 = async (p: string, 给 = 甲) => {
  const r = 成(await 以(总管, () => 分配公海项目([p], 给.id)));
  expect(r.分到).toEqual([p]);
  return () => 以(总管, () => 撤销公海项目("分配", [p], 给.id, r.整包));
};
const 在公海 = async (c: string) => !!(await raw.customerPool.findUnique({ where: { customerId: c } }));
const 设限额 = async (开: boolean) => { await 写能力开关("lead-quota", 开); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  号 = 0;
  总管 = await 造人("总管", "ADMIN", "director", null);
  市场 = await 造人("市场", "SALES", "marketing_mgr", null);
  甲 = await 造人("甲", "SALES", "sales", "外贸");
  乙 = await 造人("乙", "SALES", "sales", "外贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, false);
  await 设限额(true);
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); invalidateSettingsCache(); });

describe("撤销公海分配退回本月已分（T-0875）", () => {
  it("客户行：撤销退一个；再分给同一人照常计", async () => {
    const { c } = await 公海客户();
    const 撤 = await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(1);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect([await 在公海(c), await 本月已分(甲.id)]).toEqual([true, 0]);
    await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(1);
  });

  it("项目行整包：撤销退一个；再分给同一人照常计", async () => {
    const { c, p } = await 公海客户();
    const 撤 = await 分项目(p);
    expect(await 本月已分(甲.id)).toBe(1);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect([await 在公海(c), await 本月已分(甲.id)]).toEqual([true, 0]);
    await 分项目(p);
    expect(await 本月已分(甲.id)).toBe(1);
  });

  it("一批里只撤一位：只退这一位；没恢复过的那位撤了不退别人的", async () => {
    const a = await 公海客户({ 有项目: false }), b = await 公海客户({ 有项目: false }), 没 = await 公海客户({ 恢复: false, 有项目: false });
    const 撤 = await 分客户([a.c, b.c, 没.c]);
    expect(await 本月已分(甲.id)).toBe(2);
    expect(await 撤([没.c])).toMatchObject({ ok: true, updated: 1 });
    expect(await 本月已分(甲.id)).toBe(2);
    expect(await 撤([a.c])).toMatchObject({ ok: true, updated: 1 });
    expect(await 本月已分(甲.id)).toBe(1);
  });

  it("分配行没有项目号（客户名下没有公海项目、也没补培育）也退", async () => {
    const { c } = await 公海客户({ 有项目: false });
    await raw.project.create({ data: { name: "在推的", customerId: c, ownerId: 乙.id, creatorId: 乙.id, bizLine: "外贸" } });
    const 撤 = await 分客户([c]);
    expect(await raw.entLeadAssign.findMany({ select: { projectId: true, toUserId: true } })).toEqual([{ projectId: null, toUserId: 甲.id }]);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect(await 本月已分(甲.id)).toBe(0);
  });

  it("重复撤、两个请求同时撤：只退一次，别的分配不少", async () => {
    const 别的 = await 公海客户(), { c } = await 公海客户();
    await 分客户([别的.c]);
    const 撤 = await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(2);
    await Promise.all([撤(), 撤()]);
    await 撤();
    expect([await 在公海(c), await 在公海(别的.c), await 本月已分(甲.id)]).toEqual([true, false, 1]);
  });

  it("修之前撤过、没退的旧行不动：只退这一次的", async () => {
    const { c, p } = await 公海客户();
    await raw.entLeadAssign.create({ data: { projectId: p, toUserId: 甲.id, byUserId: 总管.id, counted: true, month: 月份(), createdAt: new Date(Date.now() - 30_000) } });
    const 撤 = await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(2);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect(await 本月已分(甲.id)).toBe(1);
  });

  it("跨月撤销：退的是分配那个月，新月份的数不动", async () => {
    const 月初 = businessDayjs().startOf("month").valueOf();
    vi.useFakeTimers({ toFake: ["Date"], now: 月初 - 5 * 60_000 });
    const 上月 = 月份();
    const { c } = await 公海客户();
    const 撤 = await 分客户([c]);
    vi.setSystemTime(月初 + 5 * 60_000);
    const 本月 = 月份();
    expect(本月).not.toBe(上月);
    await 分客户([(await 公海客户()).c]);
    expect([await 本月已分(甲.id, 上月), await 本月已分(甲.id, 本月)]).toEqual([1, 1]);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect([await 本月已分(甲.id, 上月), await 本月已分(甲.id, 本月)]).toEqual([0, 1]);
  });

  it("撤销被没了结的移交拦下：客户行、项目行都不退", async () => {
    const a = await 公海客户(), b = await 公海客户();
    const 撤a = await 分客户([a.c]), 撤b = await 分项目(b.p);
    expect(await 以(甲, () => assignSalesOwner([a.c, b.c], 乙.id))).toMatchObject({ ok: true });
    expect(await raw.entHandover.count({ where: { status: "待确认" } })).toBeGreaterThan(0);
    expect(await 撤a()).toMatchObject({ ok: false });
    expect(await 撤b()).toMatchObject({ ok: false });
    expect([await 在公海(a.c), await 在公海(b.c), await 本月已分(甲.id)]).toEqual([false, false, 2]);
  });

  it("限额关着：撤销照做，数也退（自动分配仍按已分谁少排）", async () => {
    await 设限额(false);
    const { c } = await 公海客户();
    const 撤 = await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(1);
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect([await 在公海(c), await 本月已分(甲.id)]).toEqual([true, 0]);
  });

  /** 分给甲 → 撤销 → 再分给同一人、再撤 → 分给别人，每次都计 1；最后满额照拦 */
  const 反复分 = async (分: (给: 人) => Promise<() => Promise<unknown>>, 拦: (给: 人) => Promise<unknown>, 查撤后: () => Promise<void>) => {
    for (const 给 of [甲, 甲, 乙]) {
      const 撤 = await 分(给);
      expect(await 本月已分(给.id)).toBe(1);
      expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
      expect(await 本月已分(给.id)).toBe(0);
      await 查撤后();
    }
    await raw.entLeadQuota.create({ data: { userId: 甲.id, quota: 1, setById: 总管.id } });
    await raw.entLeadAssign.create({ data: { toUserId: 甲.id, byUserId: 总管.id, counted: true, month: 月份() } });
    expect(JSON.stringify(await 拦(甲))).toContain("分满了");
    expect(await 本月已分(甲.id)).toBe(1);
  };
  const 进公海于 = async (c: string) => (await raw.customerPool.findUniqueOrThrow({ where: { customerId: c } })).at;

  it("没有进公海留痕（导入直接进公海）客户行：撤销后公海时刻不变，再分照计、满额照拦", async () => {
    const { c, at } = await 公海客户({ 无留痕: true });
    await 反复分((给) => 分客户([c], 给), (给) => 以(总管, () => 分配公海([c], 给.id)), async () => expect(await 进公海于(c)).toEqual(at));
    expect(await 在公海(c)).toBe(true);
  });

  it("没有进公海留痕（导入直接进公海）项目行整包：撤销后公海时刻不变，再分照计、满额照拦", async () => {
    const { c, p, at } = await 公海客户({ 无留痕: true });
    await 反复分((给) => 分项目(p, 给), (给) => 以(总管, () => 分配公海项目([p], 给.id)), async () => expect(await 进公海于(c)).toEqual(at));
    expect(await 在公海(c)).toBe(true);
  });

  it("没有进公海留痕、分配方式本来就是公海捞取（出公海不写历史，拿不到原时刻）：按最近一次恢复的时刻，再分照计", async () => {
    const { c } = await 公海客户({ 无留痕: true, 分配方式: "公海捞取" });
    const 恢复于 = (await raw.auditLog.findFirstOrThrow({ where: { action: "pool-restore" } })).at;
    await 反复分((给) => 分客户([c], 给), (给) => 以(总管, () => 分配公海([c], 给.id)), async () => expect(await 进公海于(c)).toEqual(恢复于));
  });

  it("没有进公海留痕、没恢复过：撤销后公海时刻也不变，再分不计", async () => {
    const { c, at } = await 公海客户({ 无留痕: true, 恢复: false });
    expect(await (await 分客户([c]))()).toMatchObject({ ok: true, updated: 1 });
    expect(await 进公海于(c)).toEqual(at);
    await 分客户([c]);
    expect(await 本月已分(甲.id)).toBe(0);
  });
});
