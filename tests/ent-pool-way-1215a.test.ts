/**
 * 1215A-07 公海捞取记法：客户、跟着带走的公海项目都记「公海捞取」，原值进历史，撤销还原，两人同时领只成一个
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 领取, 撤销公海, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(bizRole === "sales" ? { line: "内贸" } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, assignWay: string | null = null) =>
  (await prisma.customer.create({ data: { name: `客户${++序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: ownerId, assignWay } })).id;
const 项目 = async (customerId: string, ownerId: string, extra: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: `项目${++序号}`, customerId, ownerId, creatorId: ownerId, ...extra } })).id;
const 分配of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { assignWay: true } })).assignWay;
const 锁of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { assignLock: true } })).assignLock;
const 方式of = async (p: string) => (await prisma.project.findUniqueOrThrow({ where: { id: p }, select: { assignMode: true } })).assignMode;
const 只留参与 = async (...们: 人[]) => {
  const 全部 = await prisma.entMember.findMany({ select: { userId: true } });
  await setSetting(自动分配不参与key, 全部.map((x) => x.userId).filter((id) => !们.some((u) => u.id === id)));
  invalidateSettingsCache();
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管理", "ADMIN", "director");
  市场 = await 造人("mkt", "市场同事", "SALES", "marketing_mgr");
  甲 = await 造人("jia", "销售甲某", "SALES", "sales");
  乙 = await 造人("yi", "销售乙某", "SALES", "sales");
  丙 = await 造人("bing", "销售丙某", "SALES", "sales");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();

// 1215A-07：公海领走 / 分走记「公海捞取」，客户和跟着带走的公海项目都写，原值进历史，撤销还原（E-1275 回 1、E-1284 第 3 题、E-1291、E-1292）
const 历史of = (entity: "Customer" | "Project", id: string) => prisma.auditLog.findMany({ where: { entity, entityId: id, action: "pool-way" }, orderBy: [{ at: "asc" }, { id: "asc" }] });
const 公海客户 = async (assignWay: string | null, 项目方式: string | null) => {
  const c = await 客户(乙.id, assignWay);
  const 公海项 = await 项目(c, 乙.id, { pooledAt: new Date(), phase: "线索", ownerId: "", assignMode: 项目方式 });
  const 自己项 = await 项目(c, 乙.id, { assignMode: "个人自持" });
  await prisma.customerPool.create({ data: { customerId: c, reason: "手动" } });
  return { c, 公海项, 自己项 };
};
const 没带走的项目不改 = async (p: string) => expect(await 方式of(p)).toBe("个人自持");

describe("1215A-07 领取 / 分配：客户和带走的公海项目都记公海捞取，原值进历史", () => {
  for (const 入口 of ["领取", "分配公海"] as const) {
    it(`${入口}：客户、项目分配方式都写公海捞取；各一条历史（原值、谁）；没带走的项目不改`, async () => {
      const { c, 公海项, 自己项 } = await 公海客户("指定分配", "个人自持");
      const r = 入口 === "领取" ? await 以(丙, () => 领取([c])) : await 以(总管, () => 分配公海([c], 丙.id));
      expect(r).toMatchObject({ ok: true, updated: 1 });
      expect(await 分配of(c)).toBe("公海捞取");
      expect(await 方式of(公海项)).toBe("公海捞取");
      await 没带走的项目不改(自己项);
      const 客史 = await 历史of("Customer", c), 项史 = await 历史of("Project", 公海项);
      expect(客史).toHaveLength(1);
      expect(项史).toHaveLength(1);
      expect(JSON.parse(客史[0].detail!)).toMatchObject({ 原: "指定分配", 新: "公海捞取", 事由: 入口 === "领取" ? "领取" : "分配" });
      expect(JSON.parse(项史[0].detail!)).toMatchObject({ 原: "个人自持", 新: "公海捞取" });
      expect(客史[0].userId).toBe(入口 === "领取" ? 丙.id : 总管.id);
      expect(客史[0].summary).toContain("「指定分配」改为「公海捞取」");
    });
  }

  it("原值为空：客户、项目都写，历史里原值记 null、摘要写（空）", async () => {
    const { c, 公海项 } = await 公海客户(null, null);
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
    expect(JSON.parse((await 历史of("Customer", c))[0].detail!).原).toBeNull();
    expect((await 历史of("Project", 公海项))[0].summary).toContain("「（空）」改为「公海捞取」");
  });

  it("本来就是公海捞取：不写、不记历史", async () => {
    const { c, 公海项 } = await 公海客户("公海捞取", "公海捞取");
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 历史of("Customer", c)).toHaveLength(0);
    expect(await 历史of("Project", 公海项)).toHaveLength(0);
  });

  it("撤销领取：客户和项目分配方式照还原值，各再记一条撤销历史；撤销分配同理", async () => {
    for (const 入口 of ["领取", "分配"] as const) {
      const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
      const r = 入口 === "领取" ? await 以(丙, () => 领取([c])) : await 以(总管, () => 分配公海([c], 丙.id));
      if (!r.ok) throw new Error("没领成");
      const 撤 = await 以(入口 === "领取" ? 丙 : 总管, () => 撤销公海(入口, JSON.parse(JSON.stringify(r.原负责人)), r.带过来, 入口 === "分配" ? 丙.id : undefined, r.公海项目));
      expect(撤).toMatchObject({ ok: true, updated: 1 });
      expect(await 分配of(c)).toBe("指定分配");
      expect(await 方式of(公海项)).toBe("个人自持");
      const 项史 = await 历史of("Project", 公海项), 客史 = await 历史of("Customer", c);
      expect(项史.map((x) => JSON.parse(x.detail!).事由)).toEqual([入口 === "领取" ? "领取" : "分配", 入口 === "领取" ? "撤销领取" : "撤销分配"]);
      expect(客史).toHaveLength(2);
      expect(JSON.parse(客史[1].detail!)).toMatchObject({ 原: "公海捞取", 新: "指定分配" });
    }
  });

  it("分公海项目（P-公海-10 整包出公海）：客户和一起带出的别的公海项目也记公海捞取", async () => {
    const { c, 公海项 } = await 公海客户("个人自持", "指定分配");
    const 点的 = await 项目(c, 乙.id, { pooledAt: new Date(), phase: "线索", ownerId: "" });
    expect(await 以(总管, () => 分配公海项目([点的], 丙.id))).toMatchObject({ ok: true, 分到: [点的] });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
    expect(await 历史of("Customer", c)).toHaveLength(1);
    expect(await 历史of("Project", 公海项)).toHaveLength(1);
  });

  it("两人同时领同一位：只成一个，客户和项目的历史各只一条", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    const 两个 = await Promise.allSettled([以(丙, () => 领取([c])), 以(甲, () => 领取([c]))]);
    const 成 = 两个.filter((x) => x.status === "fulfilled" && x.value.ok && (x.value as { updated: number }).updated === 1);
    expect(成).toHaveLength(1);
    expect(await 历史of("Customer", c)).toHaveLength(1);
    expect(await 历史of("Project", 公海项)).toHaveLength(1);
  });

  it("字典「公海捞取」被改名：写新名、历史里记当时的新叫法；被停用：客户、项目都不写、不记历史", async () => {
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-2" }, update: { name: "公海拿到" }, create: { id: "dict-assign-2", kind: "assign", name: "公海拿到", active: true, sort: 2 } });
    const a = await 公海客户("指定分配", "个人自持");
    expect(await 以(丙, () => 领取([a.c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(a.c)).toBe("公海拿到");
    expect(await 方式of(a.公海项)).toBe("公海拿到");
    expect(JSON.parse((await 历史of("Project", a.公海项))[0].detail!).新).toBe("公海拿到");
    await prisma.entDictItem.update({ where: { id: "dict-assign-2" }, data: { active: false } });
    const b = await 公海客户("指定分配", "个人自持");
    expect(await 以(丙, () => 领取([b.c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(b.c)).toBe("指定分配");
    expect(await 方式of(b.公海项)).toBe("个人自持");
    expect(await 历史of("Customer", b.c)).toHaveLength(0);
    expect(await 历史of("Project", b.公海项)).toHaveLength(0);
  });
});
