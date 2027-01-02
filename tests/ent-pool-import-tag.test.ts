/**
 * E-604 三：
 *   1. 导入的线索、负责人没记过有效沟通就手动放回公海 → 项目带 poolTagAt（= pooledAt）「导入后未沟通即放回」小标
 *   2. 放回公海的原因里不再有「客户主动终止」（E-608 四，服务端拒、选项里没有）
 *   3. 公海列表显示小标 + 筛选：只给销售管理、总管理、系统管理员（读公海页 选.看小标），两条路（客户行 SQL、项目行内存）都接
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 注入待认领起点 } from "./helpers/pending-claim-start";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 选的原因, 可选项 } from "@/lib/biz-core/dict";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 导入未沟通放回标回填 } from "@/lib/project/import-history-db"; import { 标导入未沟通放回 } from "@/lib/biz-core/import-history-read";

type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 乙: 人;
let 序 = 0;
const 够 = "线索质量不达标";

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
  注入待认领起点();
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

describe("放回公海不能选「客户主动终止」（E-608 四）", () => {
  it("服务端拒：裸值、带说明的、前后空白都拒；别的原因照旧", async () => {
    expect(await 选的原因("recycle", "客户主动终止")).toMatchObject({ ok: false, error: expect.stringContaining("客户主动终止") });
    expect(await 选的原因("recycle", `客户主动终止：${"字".repeat(30)}`)).toMatchObject({ ok: false });
    expect(await 选的原因("recycle", "  客户主动终止  ")).toMatchObject({ ok: false });
    expect(await 选的原因("recycle", "超时未跟进")).toEqual({ ok: true, 值: "超时未跟进" });
  });

  it("选项里没有（含老库字典里还存着这一项的）", async () => {
    expect(await 可选项("recycle")).not.toContain("客户主动终止");
    await raw.entDictItem.create({ data: { kind: "recycle", name: "客户主动终止", active: true, sort: 99 } });
    expect(await 可选项("recycle")).not.toContain("客户主动终止");
    expect(await 可选项("recycle")).toContain("线索质量不达标");
  });

  it("入口一、客户放回公海：拒；入口二、项目放回公海：拒；库里没落东西", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c);
    expect(await 放进公海([c], "客户主动终止")).toMatchObject({ ok: false });
    expect(await 放回公海(乙, p, "客户主动终止")).toMatchObject({ ok: false });
    expect(await raw.customerPool.count({ where: { customerId: c } })).toBe(0);
    expect((await 项目of(p)).pooledAt).toBeNull();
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

  const 导入项目 = async () => {
    const c = await 客户(乙.id);
    return { c, p: await 项目(乙.id, c, { importedAt: new Date(vi.getMockedSystemTime()!.getTime() - 30 * 86_400_000) }) };
  };
  const 认沟通 = {
    对照表: (id: string) => raw.entExternalRef.create({ data: { source: "xbb", entity: "followup", externalId: `ext-${id}`, targetId: id, fingerprint: "f", written: "{}", raw: "{}" } }),
    导入记录: async (id: string, kind = "create") => {
      const b = await raw.entImportBatch.create({ data: { source: "excel" } });
      await raw.entImportRow.create({ data: { batchId: b.id, entity: "followup", externalId: `ext-${id}`, targetId: id, kind, written: "{}" } });
    },
  };

  it.each(["对照表", "导入记录"] as const)("只有导入来的有效沟通（%s认出）→ 带标；项目放回、客户放回两个入口", async (哪) => {
    const a = await 导入项目();
    await 认沟通[哪]((await 记沟通(a.c, 乙.id)).id);
    expect(await 放回公海(乙, a.p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(a.p))).toBe(true);
    const b = await 导入项目();
    await 认沟通[哪]((await 记沟通(b.c, 乙.id)).id);
    expect(await 放进公海([b.c], 够)).toMatchObject({ ok: true });
    expect(带标(await 项目of(b.p))).toBe(true);
  });

  it("导入来的之外本人又在系统里新记了一条有效的 → 不带", async () => {
    const { c, p } = await 导入项目();
    await 认沟通.对照表((await 记沟通(c, 乙.id)).id);
    await 记沟通(c, 乙.id);
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("导入记录只有 update（不是导入建的沟通）→ 仍算本人记的，不带", async () => {
    const { c, p } = await 导入项目();
    await 认沟通.导入记录((await 记沟通(c, 乙.id)).id, "update");
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("回填（只给名单）同样不认导入来的沟通", async () => {
    vi.setSystemTime(new Date(vi.getMockedSystemTime()!.getTime() + 5 * 3_600_000)); // 小标上线之后
    const { c, p } = await 导入项目();
    await 认沟通.导入记录((await 记沟通(c, 乙.id)).id);
    await 放回公海(乙, p, 够);
    await raw.project.update({ where: { id: p }, data: { poolTagAt: null } });
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 1, 名单: [p] });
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

  it("回填只认入池时刻那条留痕：更早一轮手动放回、这次是别的路径直接进公海的不标", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    await 放回公海(乙, p, 够); // 更早一轮手动放回（留痕 at = 那一刻）
    await raw.project.update({ where: { id: p }, data: { poolTagAt: null, pooledAt: new Date("2026-12-01T09:00:00Z") } }); // 后来被领走，这次进公海没有 pool-release 留痕
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 0, 名单: [] });
  });

  it("回填：默认不写（只给名单）；开了开关才写，可重跑", async () => {
    vi.setSystemTime(new Date("2026-12-01T08:00:00Z")); // 小标上线之后的放回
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


describe("「导入的线索」不再只认 importedAt（c2 上全空）", () => {
  const 来源 = (entity: string, targetId: string) =>
    raw.entExternalRef.create({ data: { source: "xbb", entity, externalId: `ext-${targetId}`, targetId, fingerprint: "f", written: "{}", raw: "{}" } });
  /** 直接按「留痕 + 标」走：留痕人、原负责人、理由可指定（走放回公海入口时留痕人固定是当前用户） */
  async function 带留痕标(p: string, 留痕: { userId: string; fromOwnerId: string | null; reason?: string }) {
    const 现在 = new Date("2026-12-01T03:00:00Z");
    await raw.project.update({ where: { id: p }, data: { pooledAt: 现在 } });
    await raw.projectNodeLog.create({ data: { projectId: p, userId: 留痕.userId, at: 现在, toPhase: "线索", toNode: "潜客培育", kind: "pool-release", fromOwnerId: 留痕.fromOwnerId, reason: 留痕.reason ?? 够 } });
    await raw.$transaction(async (tx) => { await 标导入未沟通放回(tx as never, [p], 现在); });
    return 带标(await 项目of(p));
  }

  it("importedAt 空、客户在对照表 → 带标", async () => {
    const c = await 客户(乙.id); await 来源("customer", c);
    const p = await 项目(乙.id, c);
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(true);
  });

  it("importedAt 空、项目自己在对照表 / 客户在导入记录（create）→ 带标", async () => {
    const c = await 客户(乙.id); const p = await 项目(乙.id, c); await 来源("opportunity", p);
    await 放回公海(乙, p, 够);
    expect(带标(await 项目of(p))).toBe(true);
    const c2 = await 客户(乙.id); const p2 = await 项目(乙.id, c2);
    const b = await raw.entImportBatch.create({ data: { source: "excel" } });
    await raw.entImportRow.create({ data: { batchId: b.id, entity: "customer", externalId: "e1", targetId: c2, kind: "create", written: "{}" } });
    await 放回公海(乙, p2, 够);
    expect(带标(await 项目of(p2))).toBe(true);
  });

  it("补建项目（11-17 潜客培育，客户导入、项目自己没来源）→ 带标", async () => {
    const c = await 客户(乙.id); await 来源("customer", c);
    const p = await 项目(乙.id, c, { importBatch: "补建", creatorId: "system" });
    await 放回公海(乙, p, 够);
    expect(带标(await 项目of(p))).toBe(true);
  });

  it("纯新建客户的项目（没有任何导入来源）→ 不带；别的客户在对照表也不连累", async () => {
    const 别 = await 客户(乙.id); await 来源("customer", 别);
    const c = await 客户(乙.id); const p = await 项目(乙.id, c);
    await 放回公海(乙, p, 够);
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("系统自动回收 / 离职交接 / 历史分析留痕 → 不带；销售自选「超时未跟进」算人手 → 带", async () => {
    const mk = async () => { const c = await 客户(乙.id); await 来源("customer", c); return 项目(乙.id, c); };
    expect(await 带留痕标(await mk(), { userId: "system", fromOwnerId: 乙.id, reason: "超时未跟进" })).toBe(false);
    expect(await 带留痕标(await mk(), { userId: 老板.id, fromOwnerId: 乙.id, reason: "成员停用，放进公海" })).toBe(false);
    expect(await 带留痕标(await mk(), { userId: "history-analysis", fromOwnerId: 乙.id })).toBe(false);
    expect(await 带留痕标(await mk(), { userId: "history-analysis", fromOwnerId: null })).toBe(false);
    expect(await 带留痕标(await mk(), { userId: 乙.id, fromOwnerId: 乙.id, reason: "超时未跟进" })).toBe(true);
  });

  it("原负责人在这位客户上有有效沟通 → 不带（客户导入、importedAt 空）", async () => {
    const c = await 客户(乙.id); await 来源("customer", c);
    const p = await 项目(乙.id, c); await 记沟通(c, 乙.id);
    await 放回公海(乙, p, 够);
    expect(带标(await 项目of(p))).toBe(false);
  });

  it("回填只补上线后的放回：上线前（07:39Z 之前）的放回补不出、上线后的补得出", async () => {
    const c = await 客户(乙.id);
    const 前 = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    vi.setSystemTime(new Date("2026-12-01T07:38:59Z"));
    await 放回公海(乙, 前, 够);
    const c2 = await 客户(乙.id);
    const 后 = await 项目(乙.id, c2, { importedAt: new Date("2026-11-01T00:00:00Z") });
    vi.setSystemTime(new Date("2026-12-01T07:39:00Z"));
    await 放回公海(乙, 后, 够);
    await raw.project.updateMany({ where: { id: { in: [前, 后] } }, data: { poolTagAt: null } }); // 假装都漏打了
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 1, 名单: [后] });
  });

  it("小标上线时刻设置读不到：回填不补打任何一条（只读保守），并记日志", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (globalThis as unknown as { __pendingClaimStarts?: { 提醒过: Set<string> } }).__pendingClaimStarts?.提醒过.clear();
    const c = await 客户(乙.id);
    const p = await 项目(乙.id, c, { importedAt: new Date("2026-11-01T00:00:00Z") });
    vi.setSystemTime(new Date("2026-12-01T08:00:00Z"));
    await 放回公海(乙, p, 够);
    await raw.project.updateMany({ where: { id: p }, data: { poolTagAt: null } });
    注入待认领起点({ 小标上线: null });
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 0, 名单: [] });
    expect(warn.mock.calls.some((c) => String(c[0]).includes("「小标上线」"))).toBe(true);
    注入待认领起点();
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 1, 名单: [p] });
    warn.mockRestore();
  });

  it("导入客户名下、销售后来手动新建的线索项目：被人手放回且原负责人无沟通 → 带标（按客户是否导入判断）", async () => {
    const c = await 客户(乙.id); await 来源("customer", c);
    const p = await 项目(乙.id, c); // 项目自己没来源、没 importedAt，是销售后来手动建的
    expect(await 放回公海(乙, p, 够)).toEqual({ ok: true });
    expect(带标(await 项目of(p))).toBe(true);
  });

  it("回填（只给名单）也认客户来源", async () => {
    vi.setSystemTime(new Date("2026-12-01T08:00:00Z"));
    const c = await 客户(乙.id); await 来源("customer", c);
    const p = await 项目(乙.id, c);
    await 放回公海(乙, p, 够);
    await raw.project.update({ where: { id: p }, data: { poolTagAt: null } });
    expect(await 导入未沟通放回标回填({ dryRun: true })).toMatchObject({ 该标: 1, 名单: [p] });
  });
});

describe("公海列表小标 + 筛选（第二阶段）", () => {
  const 导入 = { importedAt: new Date("2026-11-01T00:00:00Z") };
  /** 三类行：A 客户行带标（客户放进公海带项目）、B 客户行没标（有沟通）、C 项目行带标（项目放回，客户不进公海，别人名下的客户） */
  async function 造三() {
    const a = await 客户(乙.id); await 项目(乙.id, a, 导入); await 放进公海([a], 够);
    const b = await 客户(乙.id); await 项目(乙.id, b, 导入); await 记沟通(b, 乙.id); await 放进公海([b], 够);
    const cc = await 客户(老板.id); const cp = await 项目(乙.id, cc, 导入); await 放回公海(乙, cp, 够);
    return { a, b, cc, cp };
  }
  const 读 = (sp: Record<string, string>, 看小标: boolean, 页大 = 50) => 读公海页(老板, sp, 1, 页大, undefined, { 看小标 });
  const 带的 = (页: Awaited<ReturnType<typeof 读>>) => 页.行.filter((r) => r.导入未沟通).map((r) => r.customerId).sort();

  it("能看小标：客户行、项目行都带；筛选只剩带标的；总数、属性数跟着", async () => {
    const { a, b, cc } = await 造三();
    const 全 = await 读({}, true);
    expect(全.总数).toBe(3);
    expect(带的(全)).toEqual([a, cc].sort());
    expect(全.行.find((r) => r.customerId === b)?.导入未沟通).toBeUndefined();
    const 筛 = await 读({ 导入未沟通: "1" }, true);
    expect(筛.行.map((r) => r.customerId).sort()).toEqual([a, cc].sort());
    expect(筛.总数).toBe(2);
    expect(筛.属性数.全部).toBe(2);
  });

  it("按名单一条一行：同一位客户一个带标、一个不带，只有带标的那条显示、筛后剩 1 条；看不了小标的人都不带（T-0883）", async () => {
    const c = await 客户(乙.id);
    const 标的 = await 项目(乙.id, c, 导入);
    const 不标 = await 项目(乙.id, c, 导入);
    await 放进公海([c], 够);
    await raw.project.update({ where: { id: 不标 }, data: { poolTagAt: null } });
    const 名单读 = (sp: Record<string, string>, 看小标: boolean) => 读公海页(老板, sp, 1, 50, { open: "1" }, { 看小标 });
    const 全 = await 名单读({}, true);
    expect(全.行.map((r) => r.projectId).sort()).toEqual([标的, 不标].sort());
    expect(全.行.filter((r) => r.导入未沟通).map((r) => r.projectId)).toEqual([标的]);
    const 筛 = await 名单读({ 导入未沟通: "1" }, true);
    expect(筛.行.map((r) => r.projectId)).toEqual([标的]);
    expect(筛.总数).toBe(1);
    expect((await 名单读({}, false)).行.some((r) => r.导入未沟通)).toBe(false);
  });

  it("销售（不能看小标）：行不带这一格，带筛选参数也忽略（总数不变）", async () => {
    await 造三();
    const 全 = await 读({ 导入未沟通: "1" }, false);
    expect(全.总数).toBe(3);
    expect(带的(全)).toEqual([]);
    expect(全.行.some((r) => "导入未沟通" in r)).toBe(false);
  });

  it("组合：筛选和关键词、排序一起用；被领走再进公海旧标失效；回收站项目不算", async () => {
    const { a, cp } = await 造三();
    expect((await 读({ 导入未沟通: "1", keyword: "不存在的词" }, true)).总数).toBe(0);
    expect((await 读({ 导入未沟通: "1", 排序: "created" }, true)).总数).toBe(2);
    // 项目行：pooledAt 变了就不带
    await raw.project.update({ where: { id: cp }, data: { pooledAt: new Date("2026-12-02T00:00:00Z") } });
    expect((await 读({ 导入未沟通: "1" }, true)).总数).toBe(1);
    // 客户行：名下项目进回收站就不带
    await raw.project.updateMany({ where: { customerId: a }, data: { deletedAt: new Date() } });
    expect((await 读({ 导入未沟通: "1" }, true)).总数).toBe(0);
  });

  it("2,000 行公海筛选：结果对、不慢", async () => {
    const 批 = Array.from({ length: 2000 }, (_, i) => ({ id: `perf-c${i}`, name: `批量客户${i}`, phone: "", salesOwnerId: 乙.id }));
    await raw.customer.createMany({ data: 批 });
    await raw.customerPool.createMany({ data: 批.map((c, i) => ({ customerId: c.id, userId: null, reason: "项目超时", at: new Date(1_780_000_000_000 + i * 1000) })) });
    const 标 = new Date("2026-11-30T00:00:00Z");
    await raw.project.createMany({ data: 批.slice(0, 40).map((c, i) => ({ id: `perf-p${i}`, name: `批量项目${i}`, customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, pooledAt: 标, poolTagAt: 标 })) });
    await raw.project.createMany({ data: 批.slice(40, 80).map((c, i) => ({ id: `perf-q${i}`, name: `批量旧标${i}`, customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, pooledAt: new Date(标.getTime() + 1000), poolTagAt: 标 })) });
    const t = Date.now();
    const 筛 = await 读({ 导入未沟通: "1" }, true, 20);
    const 用 = Date.now() - t;
    expect(筛.总数).toBe(40);
    expect(筛.行).toHaveLength(20);
    expect(筛.行.every((r) => r.导入未沟通)).toBe(true);
    expect(用).toBeLessThan(1500);
  });
});
