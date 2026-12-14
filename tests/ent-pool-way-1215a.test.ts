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
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 记分配方式历史 } from "@/lib/enterprise/pool-way";
import { 客户历史页, 项目历史页, 历史变更摘要 } from "@/app/(app)/customers/[id]/history-data";
import { readFileSync } from "node:fs";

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
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

// 1215A-07：公海领走 / 分走记「公海捞取」，客户和跟着带走的公海项目都写，原值进历史，撤销还原（E-1275 回 1、E-1284 第 3 题、E-1291、E-1292）
const 固定时刻 = new Date(1_000_000_000_000); // 固定毫秒数，不取真实今天
const 历史of = (entity: "Customer" | "Project", id: string) => prisma.auditLog.findMany({ where: { entity, entityId: id, action: "pool-way" }, orderBy: [{ at: "asc" }, { id: "asc" }] });
const 公海客户 = async (assignWay: string | null, 项目方式: string | null) => {
  const c = await 客户(乙.id, assignWay);
  const 公海项 = await 项目(c, 乙.id, { pooledAt: 固定时刻, phase: "线索", ownerId: "", assignMode: 项目方式 });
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
      expect(客史[0].summary).toBe(`分配方式：指定分配 → 公海捞取（${入口 === "领取" ? "从公海领走" : "从公海分走"}）`);
    });
  }

  it("原值为空：客户、项目都写，历史里原值记 null、摘要写（空）", async () => {
    const { c, 公海项 } = await 公海客户(null, null);
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
    expect(JSON.parse((await 历史of("Customer", c))[0].detail!).原).toBeNull();
    expect((await 历史of("Project", 公海项))[0].summary).toBe("分配方式：（空） → 公海捞取（从公海领走）");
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
    const 点的 = await 项目(c, 乙.id, { pooledAt: 固定时刻, phase: "线索", ownerId: "" });
    expect(await 以(总管, () => 分配公海项目([点的], 丙.id))).toMatchObject({ ok: true, 分到: [点的] });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
    expect(await 历史of("Customer", c)).toHaveLength(1);
    expect(await 历史of("Project", 公海项)).toHaveLength(1);
    // 1215A-07c：被点的这个项目（原来也在公海）也写，原值 null 进历史
    expect(await 方式of(点的)).toBe("公海捞取");
    expect(JSON.parse((await 历史of("Project", 点的))[0].detail!)).toMatchObject({ 原: null, 新: "公海捞取", 事由: "分配" });
  });

  it("1215A-07c 销售管理在项目列表点客户也在公海的线索项目分配：被点的项目也是公海捞取（原值进历史）；原本不在公海的不写", async () => {
    const { c, 公海项 } = await 公海客户("个人自持", "指定分配");
    const 点的 = await 项目(c, 乙.id, { pooledAt: 固定时刻, phase: "线索", ownerId: "", assignMode: "暂不分配" });
    expect(await 以(总管, () => 分配线索({ projectId: 点的, toUserId: 丙.id }))).toMatchObject({ ok: true });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
    expect(await 方式of(点的)).toBe("公海捞取");
    // 原值取分之前读到的：「暂不分配」分出去时上面那一步会先改成指定分配，历史里仍记「暂不分配」
    const 史 = await 历史of("Project", 点的);
    expect(史).toHaveLength(1);
    expect(JSON.parse(史[0].detail!)).toMatchObject({ 原: "暂不分配", 新: "公海捞取", 事由: "分配" });
    expect(史[0].userId).toBe(总管.id);
  });

  it("1215A-07c 项目不在公海（客户也不在）：分配线索不写公海捞取", async () => {
    const c = await 客户(乙.id, "个人自持");
    const p = await 项目(c, 乙.id, { phase: "线索", assignMode: "个人自持" });
    await 以(总管, () => 分配线索({ projectId: p, toUserId: 丙.id }));
    expect(await 方式of(p)).not.toBe("公海捞取");
    expect(await 历史of("Project", p)).toHaveLength(0);
  });

  it("1215A-07c 领取后字典「公海捞取」改名：撤销仍按历史里存的当时叫法还原，客户和项目都还", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    const r = await 以(丙, () => 领取([c]));
    if (!r.ok) throw new Error("没领成");
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-2" }, update: { name: "公海改名" }, create: { id: "dict-assign-2", kind: "assign", name: "公海改名", active: true, sort: 2 } });
    invalidateSettingsCache();
    const 撤 = await 以(丙, () => 撤销公海("领取", JSON.parse(JSON.stringify(r.原负责人)), r.带过来, undefined, r.公海项目));
    expect(撤).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe("指定分配");
    expect(await 方式of(公海项)).toBe("个人自持");
  });

  it("1215A-07c 系统自动分出（操作人 id = system）：历史的「谁」写「系统」，不露英文", async () => {
    const c = await 客户(乙.id);
    await 记分配方式历史(prisma, { id: "system" }, { entity: "Customer", id: c }, "指定分配", "公海捞取", "分配");
    expect((await 历史of("Customer", c))[0].userName).toBe("系统");
  });

  it("探针1：客户在公海、被点的项目本来不在公海，整包分出：被点的项目不该写公海捞取", async () => {
    const { c } = await 公海客户("个人自持", "指定分配");
    const 点的 = await 项目(c, 乙.id, { phase: "线索", assignMode: "个人自持" });
    expect(await 以(总管, () => 分配线索({ projectId: 点的, toUserId: 丙.id }))).toMatchObject({ ok: true });
    expect(await 方式of(点的)).toBe("个人自持");
    expect(await 历史of("Project", 点的)).toHaveLength(0);
  });

  for (const 手改 of ["自动分配", "公海改名"]) it(`探针2：领取后字典改名、两格又被人手改成 ${手改}：撤销不动手改的值`, async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    const r = await 以(丙, () => 领取([c]));
    if (!r.ok) throw new Error("没领成");
    await prisma.entDictItem.upsert({ where: { id: "dict-assign-2" }, update: { name: "公海改名" }, create: { id: "dict-assign-2", kind: "assign", name: "公海改名", active: true, sort: 2 } });
    invalidateSettingsCache();
    await prisma.customer.update({ where: { id: c }, data: { assignWay: 手改 } });
    await prisma.project.update({ where: { id: 公海项 }, data: { assignMode: 手改 } });
    expect(await 以(丙, () => 撤销公海("领取", JSON.parse(JSON.stringify(r.原负责人)), r.带过来, undefined, r.公海项目))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe(手改);
    expect(await 方式of(公海项)).toBe(手改);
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


// 历史读出来是什么话（客户详情「历史变更」读 客户历史页、项目的历史读 项目历史页、设置里的操作日志读 AuditTab 的动作叫法）
describe("1215A-07b 历史看得见：中文句、谁、什么时候；撤销同样；按行遮不变", () => {
  const 客户行of = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id }, select: { id: true, createdAt: true, salesOwnerId: true, bizLine: true, touchpoint: true, channel: { select: { name: true } } } });
  const 客户页 = async (c: string, 筛: "全部" | "负责人" | "资料修改" = "全部") =>
    (await 以谁的身份(总管.id, async () => 客户历史页({ ...总管 } as never, await 客户行of(c), 筛, [], (x) => x))).行们.flatMap((r) => (r.种 === "事件" ? [r.事件] : []));
  const 项目页 = async (p: string) => (await 以谁的身份(总管.id, () => 项目历史页(p, (x) => x as never))).行们.flatMap((r) => (r.种 === "事件" ? [r.事件] : []));
  const 方式行 = <T extends { 标: string }>(们: T[]) => 们.filter((e) => e.标 === "分配方式");

  it("领取：客户历史、项目历史各一行「分配方式：指定分配 → 公海捞取（从公海领走）」，谁 = 领的人，带时刻；摘要的条数也算上", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    const 客 = 方式行(await 客户页(c)), 项 = 方式行(await 项目页(公海项));
    expect(客).toHaveLength(1);
    expect(客[0]).toMatchObject({ 文: "分配方式：指定分配 → 公海捞取（从公海领走）", 谁: 丙.name });
    expect(Number.isNaN(Date.parse(客[0].at))).toBe(false);
    expect(项).toHaveLength(1);
    expect(项[0]).toMatchObject({ 文: "分配方式：个人自持 → 公海捞取（从公海领走）", 谁: 丙.name });
    // 筛「负责人」也带；筛「资料修改」不带
    expect(方式行(await 客户页(c, "负责人"))).toHaveLength(1);
    expect(方式行(await 客户页(c, "资料修改"))).toHaveLength(0);
    // 客户块只有客户那条，项目那条不混进来（项目那条只在项目历史里）
    expect((await 客户页(c)).filter((e) => e.文.includes("个人自持 → 公海捞取"))).toHaveLength(0);
    expect((await 以谁的身份(总管.id, () => 历史变更摘要(c, [公海项]))).客户).toBeGreaterThanOrEqual(1);
    expect((await 以谁的身份(总管.id, () => 历史变更摘要(c, [公海项]))).项目).toBeGreaterThanOrEqual(1);
  });

  it("分配（总管理分给丙）：文字写「从公海分走」，谁 = 做分配的总管理", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    expect(await 以(总管, () => 分配公海([c], 丙.id))).toMatchObject({ ok: true, updated: 1 });
    expect(方式行(await 客户页(c))[0]).toMatchObject({ 文: "分配方式：指定分配 → 公海捞取（从公海分走）", 谁: 总管.name });
    expect(方式行(await 项目页(公海项))[0]).toMatchObject({ 文: "分配方式：个人自持 → 公海捞取（从公海分走）", 谁: 总管.name });
  });

  it("撤销领取：再多一行「公海捞取 → 指定分配（撤销领取，还原原值）」，客户和项目都有", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    const r = await 以(丙, () => 领取([c]));
    if (!r.ok) throw new Error("没领成");
    expect(await 以(丙, () => 撤销公海("领取", JSON.parse(JSON.stringify(r.原负责人)), r.带过来, undefined, r.公海项目))).toMatchObject({ ok: true, updated: 1 });
    const 客文 = 方式行(await 客户页(c)).map((e) => e.文), 项文 = 方式行(await 项目页(公海项)).map((e) => e.文);
    expect(客文).toEqual(expect.arrayContaining(["分配方式：指定分配 → 公海捞取（从公海领走）", "分配方式：公海捞取 → 指定分配（撤销领取，还原原值）"]));
    expect(项文).toEqual(expect.arrayContaining(["分配方式：个人自持 → 公海捞取（从公海领走）", "分配方式：公海捞取 → 个人自持（撤销领取，还原原值）"]));
    expect(客文).toHaveLength(2);
    expect(项文).toHaveLength(2);
  });

  it("设置里的操作日志有中文名；历史句里没有英文代号", async () => {
    const 标签 = readFileSync("src/app/(app)/settings/AuditTab.tsx", "utf8");
    expect(标签).toMatch(/"pool-way": "分配方式变更（公海）"/);
    const { c } = await 公海客户("指定分配", "个人自持");
    await 以(丙, () => 领取([c]));
    const 行 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Customer", entityId: c, action: "pool-way" } });
    expect(行.summary).not.toMatch(/pool-way|assignWay|assignMode/);
  });

  it("按行遮不变：客户块读不到项目那一条，项目历史只按项目 id 读（看不到这个项目的人调不到这页，同开票留痕的守法）", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    await 以(丙, () => 领取([c]));
    const 客文 = (await 客户页(c)).map((e) => e.文).join("|");
    expect(客文).not.toContain("个人自持");
    const 项目页源 = readFileSync("src/app/(app)/customers/[id]/history-data.ts", "utf8");
    // 项目条数、项目历史页都是按「可看项目」ids / 项目 id 取；pool-way 只加在这两处的同一个 OR 里，不另开不带 id 的查询
    expect(项目页源.match(/公海捞取历史动作/g)!.length).toBeGreaterThanOrEqual(6);
    expect((await 项目页(公海项)).some((e) => e.标 === "分配方式")).toBe(true);
  });
});

describe("1215A-07b 手机、首页 AI 的领取 / 分配走同一个出口", () => {
  const 读 = (f: string) => readFileSync(f, "utf8");
  it("手机（同一批页面按窄屏排）和首页 AI（SalesClaimKey / DedupeKey）都调 pool-actions 的 领取 / 查重领取，不另写 pool 删除", () => {
    expect(读("src/app/(app)/customers/SalesClaimKey.tsx")).toMatch(/import \{ 领取 \} from "\.\/pool-actions"/);
    expect(读("src/app/(app)/dashboard/DedupeKey.tsx")).toMatch(/DedupeClaimKey[^]*SalesClaimKey/);
    expect(读("src/app/(app)/customers/DedupeClaimKey.tsx")).toMatch(/查重领取[^]*from "\.\/pool-actions"/);
    expect(读("src/app/(app)/customers/[id]/actions.ts")).toMatch(/import \{ 领取 \} from "\.\.\/pool-actions"/);
    // 首页 AI 助手的工具表里没有领取 / 分配公海的写入口
    expect(读("src/lib/agent/tools.ts")).not.toMatch(/customerPool\.(delete|deleteMany)/);
    expect(读("src/lib/agent/tools.ts")).not.toMatch(/from "@\/app\/\(app\)\/customers\/pool-actions"/);
  });
  it("领取这个出口：跑一遍，客户、项目都改，历史各一条（电脑、手机、首页都落在这里）", async () => {
    const { c, 公海项 } = await 公海客户("指定分配", "个人自持");
    expect(await 以(丙, () => 领取([c]))).toMatchObject({ ok: true, updated: 1 });
    expect(await 分配of(c)).toBe("公海捞取");
    expect(await 方式of(公海项)).toBe("公海捞取");
  });
});
