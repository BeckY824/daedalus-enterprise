/**
 * E-978 第 5 条（审后必改 A）：项目放回人拆成「原列」与「带冷却的回避人」。
 *   - 项目放回人只读原列（留痕 / 交接用）：满 90 天别人领 → pool-claim 留痕来源人仍是原负责人；
 *   - 项目回避人带冷却（所有「拦」的地方）：第 89 天原负责人领不回、第 90 天能领；
 *   - 导入放进公海不记原负责人（不受冷却，与客户侧一致）；
 *   - 撤销领取重建公海行沿用原进公海时刻，不重置冷却。
 * 时钟：假「现在」，进公海时刻与期望值都按它加整天算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 放进公海, 领取, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 放回公海, 领取公海项目 } from "@/lib/project/db";
import { 公海规则 } from "@/lib/enterprise/pool-rules";
import { 项目放回人, 项目回避人 } from "@/lib/project/pool-owner";
import { 改项目, 读项目 } from "@/lib/enterprise-import/project-target";
import { defaultClient as raw } from "@/lib/prisma";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 天 = 86400000;
const 起 = new Date(Date.UTC(2000, 5, 1, 2, 30)); // 假「现在」的起点（北京 10:30）
let 甲: 人;
let 乙: 人;
let 丙: 人;
let 序号 = 0;

const 造人 = async (key: string, name: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  return { id: u.id, name, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
const 客户 = async (ownerId: string) => {
  序号 += 1;
  return (await prisma.customer.create({
    data: { name: `冷却客户${序号}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序号}`, phone: `139${String(序号).padStart(8, "0")}`, isPrimary: true } } },
  })).id;
};
const 项目 = async (customerId: string, ownerId: string) =>
  (await prisma.project.create({ data: { name: `冷却项目${++序号}`, customerId, ownerId, creatorId: ownerId } })).id;
/** 假「现在」走到进公海后第 n 天（同一个北京钟点） */
const 到第 = (n: number) => vi.setSystemTime(new Date(起.getTime() + n * 天));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(起);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  公海规则.项目能单独领 = true;
  甲 = await 造人("jia", "销售甲");
  乙 = await 造人("yi", "销售乙");
  丙 = await 造人("bing", "销售丙");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  公海规则.项目能单独领 = false;
  忘掉企业版范围();
});

describe("项目放回人（原列）与 项目回避人（带冷却）", () => {
  it("第 89 天回避人还是甲、第 90 天为空；放回人（原列）永远是甲", async () => {
    const p = await 项目(await 客户(乙.id), 甲.id);
    expect(await 以(甲, () => 放回公海(甲, p))).toEqual({ ok: true });
    for (const [n, 回避] of [[0, 甲.id], [89, 甲.id], [90, null], [200, null]] as const) {
      到第(n);
      expect(await 项目回避人(prisma, p)).toBe(回避);
      expect(await 项目放回人(prisma, p)).toBe(甲.id);
    }
  });

  it("满 90 天别人领：留痕来源人 = 原负责人（不是空）、卡点（待办）交给领取人", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(c, 甲.id);
    await 以(甲, () => 放回公海(甲, p));
    到第(95);
    expect(await 以(乙, () => 领取公海项目(乙, p))).toEqual({ ok: true });
    expect(await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: p, kind: "pool-claim" } })).toMatchObject({ fromOwnerId: 甲.id, toOwnerId: 乙.id });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ ownerId: 乙.id, pooledAt: null });
  });

  it("原负责人第 89 天领不回、满 90 天能自己领回", async () => {
    const p = await 项目(await 客户(乙.id), 甲.id);
    await 以(甲, () => 放回公海(甲, p));
    到第(89);
    expect(await 以(甲, () => 领取公海项目(甲, p))).toMatchObject({ ok: false });
    到第(90);
    expect(await 以(甲, () => 领取公海项目(甲, p))).toEqual({ ok: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ ownerId: 甲.id, pooledAt: null });
  });
});

describe("导入放进公海不受冷却", () => {
  it("导入清负责人进公海：留痕照记，poolPrevOwnerId 写空，原负责人不被挡", async () => {
    const p = await 项目(await 客户(乙.id), 甲.id);
    await prisma.$transaction(async (tx) => 改项目(tx, p, { ownerId: null }, (await 读项目(tx, p))!, new Date().toISOString(), 乙.id));
    const 行 = await raw.project.findUniqueOrThrow({ where: { id: p } });
    expect(行.pooledAt).not.toBeNull();
    expect(行.poolPrevOwnerId).toBeNull();
    expect(await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: p, kind: "pool-release" } })).toMatchObject({ fromOwnerId: 甲.id });
    expect(await 项目回避人(prisma, p)).toBeNull();
    expect(await 以(甲, () => 领取公海项目(甲, p))).toEqual({ ok: true });
  });
});

describe("撤销领取不重置冷却", () => {
  it("客户公海行重建沿用原进公海时刻", async () => {
    const c = await 客户(甲.id);
    await 以(甲, () => 放进公海([c], "超时未跟进"));
    // 库里 pool-release 留痕的时刻是引擎打的（不受假时钟），这里把公海行和留痕一起改到「假现在」前 30 天，当作 30 天前进的公海
    const 进 = new Date(起.getTime() - 30 * 天);
    await prisma.customerPool.update({ where: { customerId: c }, data: { at: 进 } });
    await prisma.customerOwnerLog.updateMany({ where: { customerId: c, kind: "pool-release" }, data: { at: 进 } });
    到第(5);
    const r = await 以(乙, () => 领取([c]));
    if (!r.ok) throw new Error(r.error);
    到第(6);
    expect(await 以(乙, () => 撤销公海("领取", r.原负责人!, r.带过来))).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: c } })).at.getTime()).toBe(进.getTime());
  });

  it("进、领、再进、领、撤销：撤销后公海行时刻 = 最后一次进公海的时刻（不是第一次）", async () => {
    const c = await 客户(甲.id);
    await 以(甲, () => 放进公海([c], "超时未跟进"));
    const 进1 = new Date(起.getTime() - 40 * 天);
    await prisma.customerPool.update({ where: { customerId: c }, data: { at: 进1 } });
    await prisma.customerOwnerLog.updateMany({ where: { customerId: c, kind: "pool-release" }, data: { at: 进1 } });
    到第(1);
    const 领1 = await 以(乙, () => 领取([c]));
    if (!领1.ok) throw new Error(领1.error);
    到第(3);
    await 以(乙, () => 放进公海([c], "超时未跟进"));
    // 引擎打的时刻不受假时钟：把第二次进公海的公海行和最近一条留痕改到假现在第 3 天
    const 进2 = new Date(起.getTime() + 3 * 天);
    await prisma.customerPool.update({ where: { customerId: c }, data: { at: 进2 } });
    const 最近放回 = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: c, kind: "pool-release", fromOwnerId: 乙.id }, orderBy: { at: "desc" } });
    await prisma.customerOwnerLog.update({ where: { id: 最近放回.id }, data: { at: 进2 } });
    到第(4);
    // E-926 二：冷却名单整名单挡、经手洗不掉。甲 40 天前被放回、中间经乙一手，第 46 天（离冷却满还远）仍被挡；第三人丙放行
    const 甲领 = await 以(甲, () => 领取([c]));
    expect(甲领.ok).toBe(false);
    if (!甲领.ok) expect(甲领.error).toContain("46 天");
    const 领2 = await 以(丙, () => 领取([c]));
    if (!领2.ok) throw new Error(领2.error);
    到第(5);
    expect(await 以(丙, () => 撤销公海("领取", 领2.原负责人!, 领2.带过来))).toMatchObject({ ok: true, updated: 1 });
    expect((await prisma.customerPool.findUniqueOrThrow({ where: { customerId: c } })).at.getTime()).toBe(进2.getTime());
  });
});
