/**
 * 公海转回冷却 · 读库（E-926 二）：名单从现有留痕推，不新建表。走真动作（放进公海、撤销公海、合并客户）+ 直接种留痕（超时转走、系统收回、项目）。
 * 时间都以 Date.now() 为基准偏移，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 放进公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
let 序 = 0;

const 造人 = async (key: string, name: string, bizRole = "sales", role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
const 客户 = async (ownerId: string, 补: Record<string, unknown> = {}) => {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } }, ...补 },
  })).id;
};
const 负责人of = async (c: string) => (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;
const 占位Id = () => 无负责人占位Id(raw);
const 并成 = async (a: string, b: string) => {
  忘掉企业版范围();
  const r = await 执行合并(prisma, a, b, 老板, { 已核对: true });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "director", "ADMIN");
  甲 = await 造人("jia", "销售甲某");
  乙 = await 造人("yi", "销售乙某");
  丙 = await 造人("bing", "销售丙某");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

import { 客户收回事件们, 项目收回事件们, 取客户冷却, 取项目冷却, 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import { 冷却设置键, 默认冷却设置, type 冷却设置 } from "@/lib/enterprise/return-cooldown";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";

const 设置 = (补: Partial<冷却设置> = {}): 冷却设置 => ({ ...默认冷却设置, ...补 });
const 项目 = async (customerId: string, ownerId: string) => (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId } })).id;

describe("设置读写", () => {
  it("没存 = 默认 90 天、三个开关全开；存了读回；留空 = 永久", async () => {
    expect(await 读冷却设置()).toEqual(默认冷却设置);
    await setSetting(冷却设置键, { 冷却天数: 30, 上级也挡: false });
    invalidateSettingsCache();
    expect(await 读冷却设置()).toEqual({ ...默认冷却设置, 冷却天数: 30, 上级也挡: false });
    await setSetting(冷却设置键, { 冷却天数: null });
    invalidateSettingsCache();
    expect((await 读冷却设置()).冷却天数).toBeNull();
  });
});

describe("客户：从留痕推名单", () => {
  it("自己放公海 → 冷却内挡转回他（真动作）；经丙领走后仍挡；到期放行", async () => {
    const c = await 客户(甲.id);
    expect((await 以(甲, () => 放进公海([c], "线索质量不达标"))).ok).toBe(true);
    const 现在 = new Date();
    const r = await 取客户冷却(prisma, c, 甲.id, 现在, 设置());
    expect(r).not.toBeNull();
    expect(await 取客户冷却(prisma, c, 乙.id, 现在, 设置())).toBeNull();
    // 丙领走（直接记领取）后再问：名单还在
    await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 丙.id } });
    await raw.customerOwnerLog.create({ data: { customerId: c, userId: 丙.id, fromOwnerId: await 占位Id(), toOwnerId: 丙.id, kind: "claim" } });
    expect(await 取客户冷却(prisma, c, 甲.id, 现在, 设置())).not.toBeNull();
    // 到期：现在往后挪冷却天数
    expect(await 取客户冷却(prisma, c, 甲.id, new Date(Date.now() + 91 * 86400_000), 设置())).toBeNull();
    expect(await 取客户冷却(prisma, c, 甲.id, new Date(Date.now() + 91 * 86400_000), 设置({ 冷却天数: null }))).not.toBeNull();
  });

  it("撤销放进公海：留痕被删，名单里没有他，不算交回", async () => {
    const c = await 客户(甲.id);
    expect((await 以(甲, () => 放进公海([c], "线索质量不达标"))).ok).toBe(true);
    expect(await 取客户冷却(prisma, c, 甲.id, new Date(), 设置())).not.toBeNull();
    await 以(甲, () => 撤销公海("放进", [{ id: c, 值: 丙.id }]));
    expect(await 负责人of(c)).toBe(甲.id);
    expect(await 取客户冷却(prisma, c, 甲.id, new Date(), 设置())).toBeNull();
  });

  it("系统收回（操作人 系统）、上级代放、超时转走（设置开 / 关）", async () => {
    const c = await 客户(乙.id);
    const 占位 = await 占位Id();
    await raw.customerOwnerLog.createMany({ data: [
      { customerId: c, userId: 系统.id, fromOwnerId: 甲.id, toOwnerId: 占位, kind: "pool-release", at: new Date(Date.now() - 3 * 86400_000) },
      { customerId: c, userId: 老板.id, fromOwnerId: 乙.id, toOwnerId: 占位, kind: "pool-release", at: new Date(Date.now() - 2 * 86400_000) },
      { customerId: c, userId: 系统.id, fromOwnerId: 丙.id, toOwnerId: 甲.id, kind: "overdue-assign", at: new Date(Date.now() - 1 * 86400_000) },
    ] });
    const 事件 = (await 客户收回事件们(prisma, [c])).get(c)!;
    expect(事件.map((e) => [e.人, e.方式]).sort()).toEqual([[乙.id, "上级代放"], [丙.id, "超时转走"], [甲.id, "系统收回"]].sort());
    const 现在 = new Date();
    expect(await 取客户冷却(prisma, c, 甲.id, 现在, 设置())).not.toBeNull();
    expect(await 取客户冷却(prisma, c, 乙.id, 现在, 设置())).not.toBeNull();
    expect(await 取客户冷却(prisma, c, 丙.id, 现在, 设置())).not.toBeNull();
    expect(await 取客户冷却(prisma, c, 丙.id, 现在, 设置({ 超时转走也记: false }))).toBeNull();
    expect(await 取客户冷却(prisma, c, 老板.id, 现在, 设置())).toBeNull();
  });

  it("合并后名单跟到留下那家：两家都在公海并，B 上的收回记录挂到 A 名下，A 的冷却认甲和丙；撤回合并后甲回到 B", async () => {
    const a = await 客户(丙.id);
    const b = await 客户(甲.id);
    expect((await 以(丙, () => 放进公海([a], "线索质量不达标"))).ok).toBe(true);
    expect((await 以(甲, () => 放进公海([b], "线索质量不达标"))).ok).toBe(true);
    expect(await 取客户冷却(prisma, a, 甲.id, new Date(), 设置())).toBeNull();
    const mergeId = await 并成(a, b);
    expect(await 取客户冷却(prisma, a, 甲.id, new Date(), 设置())).not.toBeNull();
    expect(await 取客户冷却(prisma, a, 丙.id, new Date(), 设置())).not.toBeNull();
    expect(await 取客户冷却(prisma, a, 乙.id, new Date(), 设置())).toBeNull();
    忘掉企业版范围();
    expect(await 撤回合并(prisma, mergeId, 老板)).toMatchObject({ ok: true });
    expect(await 取客户冷却(prisma, a, 甲.id, new Date(), 设置())).toBeNull();
    expect(await 取客户冷却(prisma, b, 甲.id, new Date(), 设置())).not.toBeNull();
  });
});

describe("客户：老数据导入入池补认", () => {
  const 写痕 = async (c: string, 从: string, 补: Record<string, unknown> = {}) => raw.customerOwnerLog.create({ data: { customerId: c, userId: "system", fromOwnerId: 从, toOwnerId: await 占位Id(), kind: "pool-release", ...补 } });
  const 写账 = (c: string, createdAt: Date) => raw.entImportRow.create({ data: { batch: { create: { source: "excel" } }, entity: "customer", externalId: `x${++序}`, targetId: c, kind: "create", written: "{}", createdAt } });

  it("reason 空的老导入留痕：同客户导入账本时刻对得上 → 不进名单；对不上（人工放回） → 进名单", async () => {
    const 导入的 = await 客户(甲.id), 人工的 = await 客户(甲.id), 无账的 = await 客户(甲.id);
    const 现 = new Date();
    await 写痕(导入的, 甲.id, { at: 现 });
    await 写账(导入的, new Date(现.getTime() + 5000));
    await 写痕(人工的, 甲.id, { at: 现, userId: 甲.id });
    await 写账(人工的, new Date(现.getTime() - 3600_000 * 24));
    await 写痕(无账的, 甲.id, { at: 现, userId: 甲.id });
    const 事 = await 客户收回事件们(prisma, [导入的, 人工的, 无账的]);
    expect(事.get(导入的)).toBeUndefined();
    expect(事.get(人工的)).toHaveLength(1);
    expect(事.get(无账的)).toHaveLength(1);
  });
});

describe("项目：从留痕推名单", () => {
  it("放回公海（自己 / 系统）、超时自动转算；手动转让、主动放弃转出不算；撤销留痕删了就没", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(c, 乙.id);
    const 占位 = await 占位Id();
    const 痕 = (补: { kind: string; userId: string; fromOwnerId: string | null; toOwnerId: string | null; reason?: string }) => ({ projectId: p, toPhase: "线索", toNode: "新线索", ...补 });
    await raw.projectNodeLog.createMany({ data: [
      痕({ kind: "pool-release", userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: null }),
      痕({ kind: "pool-release", userId: 系统.id, fromOwnerId: 乙.id, toOwnerId: null }),
      痕({ kind: "transfer", userId: 系统.id, fromOwnerId: 丙.id, toOwnerId: 占位, reason: `分配方式：轮转；${超时自动转理由}（原负责人超时没记有效沟通）` }),
      痕({ kind: "transfer", userId: 系统.id, fromOwnerId: 老板.id, toOwnerId: 甲.id, reason: "分配方式：轮转；同事 主动放弃（豁免）转给你" }),
      痕({ kind: "transfer", userId: 老板.id, fromOwnerId: 老板.id, toOwnerId: 甲.id }),
    ] });
    const 现在 = new Date();
    const 事件 = (await 项目收回事件们(prisma, [p])).get(p)!;
    expect(事件.map((e) => [e.人, e.方式]).sort()).toEqual([[甲.id, "自己放"], [乙.id, "系统收回"], [丙.id, "超时转走"]].sort());
    expect(await 取项目冷却(prisma, p, 甲.id, 现在, 设置())).not.toBeNull();
    expect(await 取项目冷却(prisma, p, 丙.id, 现在, 设置({ 超时转走也记: false }))).toBeNull();
    expect(await 取项目冷却(prisma, p, 老板.id, 现在, 设置())).toBeNull();
    // 撤销放进公海 = 删那条留痕
    await raw.projectNodeLog.deleteMany({ where: { projectId: p, kind: "pool-release", fromOwnerId: 甲.id } });
    expect(await 取项目冷却(prisma, p, 甲.id, 现在, 设置())).toBeNull();
  });
});

describe("事务里读设置（审后必改 B）", () => {
  it("读冷却设置(tx) 在事务里直接查那一行：不走全局缓存读、值和事务外一致；没存 = 默认", async () => {
    const { 读冷却设置 } = await import("@/lib/enterprise/return-cooldown-db");
    const { 冷却设置键 } = await import("@/lib/enterprise/return-cooldown");
    expect((await prisma.$transaction(async (tx) => 读冷却设置(tx))).冷却天数).toBe(90);
    await setSetting(冷却设置键, { 冷却天数: 7 });
    invalidateSettingsCache();
    expect((await prisma.$transaction(async (tx) => 读冷却设置(tx))).冷却天数).toBe(7);
    expect((await 读冷却设置()).冷却天数).toBe(7);
  });
});
